import type { Request, Response } from "express";
import { In, type SelectQueryBuilder } from "typeorm";
import { DBService } from "../../DB/db.service";
import { Place } from "../../DB/models";
import { cacheGet, cacheSet } from "../../DB/redis/redis.client";
import { AppError, NotFoundException } from "../../utils/errors/app.error";
import {
  isPointOfInterest,
  OSM_PROVIDER,
  reverseGeocoder,
  searchGeocoder,
  withoutInternalFields,
  type GeocodedPlace,
} from "../../utils/geocoder/photon.client";
import { successResponse } from "../../utils/response/success.response";
import type { CreatePlaceDTO, LookupPlacesQuery, ReversePlaceQuery, SearchPlacesQuery } from "./place.validation";

const EARTH_RADIUS_KM = 6371;
const KM_PER_DEGREE_LAT = 111.045;

// Geocoder answers barely change, so they are cached in Redis (when it's running).
const LOOKUP_CACHE_SECONDS = 24 * 60 * 60;
const REVERSE_CACHE_SECONDS = 7 * 24 * 60 * 60;
const NEARBY_LIMIT = 10;
/** Lookup results closer than this to the user's point are listed first. */
const LOOKUP_NEAR_KM = 50;
/** OSM keys of cities, neighbourhoods and borders: a last resort as a pin's label. */
const AREA_KEYS = new Set(["place", "boundary"]);

/** Haversine distance in km between (:lat, :lng) and the row's place, as SQL. */
const DISTANCE_SQL = `(${EARTH_RADIUS_KM} * 2 * ASIN(SQRT(
  POWER(SIN(RADIANS(place.latitude - :lat) / 2), 2) +
  COS(RADIANS(:lat)) * COS(RADIANS(place.latitude)) *
  POWER(SIN(RADIANS(place.longitude - :lng) / 2), 2)
)))`;

/** Same Haversine distance in km, computed here (for geocoder results). */
const distanceKm = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return Math.round(EARTH_RADIUS_KM * 2 * Math.asin(Math.sqrt(a)) * 1000) / 1000;
};

type PlaceWithDistance = Place & { distanceKm?: number };

class PlaceService {
  private readonly placeModel = new DBService(Place);

  // GET /places
  // Paginated list of places. Optional name filter (q) and optional radius filter
  // (lat + lng + radiusKm). With coordinates, results are nearest first and each
  // item gets `distanceKm`; without them, newest first.
  search = async (req: Request, res: Response): Promise<Response> => {
    const { page, limit, q, lat, lng, radiusKm } = req.query as unknown as SearchPlacesQuery;

    const query = this.placeModel.repo.createQueryBuilder("place");

    // Escape % and _ so they are matched literally, not as LIKE wildcards.
    if (q) {
      query.andWhere("place.name LIKE :name", { name: `%${this.escapeLike(q)}%` });
    }

    const isNearbySearch = lat !== undefined && lng !== undefined;
    if (isNearbySearch) {
      this.filterByRadius(query, lat, lng, radiusKm);
    } else {
      query.orderBy("place.createdAt", "DESC").addOrderBy("place.id", "ASC");
    }

    const total = await query.getCount();
    query.offset((page - 1) * limit).limit(limit);

    const items = isNearbySearch ? await this.getManyWithDistance(query) : await query.getMany();

    return successResponse(res, {
      data: { items, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } },
    });
  };

  // POST /places
  // Find-or-create: if a place with the same provider + providerPlaceId already exists,
  // return it with 200; otherwise insert it and return 201.
  create = async (req: Request, res: Response): Promise<Response> => {
    const { name, address, latitude, longitude, provider, providerPlaceId } = req.body as CreatePlaceDTO;
    const alreadyExists = (place: Place) =>
      successResponse(res, { message: "Place already exists", data: { place } });

    // Places without a provider id (e.g. added by hand) are never deduplicated.
    const providerKey = provider && providerPlaceId ? { provider, providerPlaceId } : null;

    if (providerKey) {
      const existing = await this.placeModel.findOneBy(providerKey);
      if (existing) return alreadyExists(existing);
    }

    try {
      const place = await this.placeModel.create({
        name,
        address: address ?? null,
        latitude,
        longitude,
        provider: provider ?? null,
        providerPlaceId: providerPlaceId ?? null,
      });
      return successResponse(res, { status: 201, message: "Place created", data: { place } });
    } catch (err) {
      // Two requests for the same place can both pass the check above; the
      // UNIQUE (provider, provider_place_id) index rejects the second insert,
      // so hand back the row the first request created.
      if (providerKey && this.isDuplicateKeyError(err)) {
        const existing = await this.placeModel.findOneBy(providerKey);
        if (existing) return alreadyExists(existing);
      }
      throw err;
    }
  };

  // GET /places/:placeId
  getById = async (req: Request, res: Response): Promise<Response> => {
    const { placeId } = req.params as { placeId: string };

    const place = await this.placeModel.findOneBy({ id: placeId });
    if (!place) {
      throw new NotFoundException("Place not found");
    }

    return successResponse(res, { data: { place } });
  };

  // GET /places/reverse?lat=&lng=
  // Pick on map: what is at the pin (from the geocoder) and places already saved within
  // radiusM (default 100 m), nearest first. `suggestion` is ready to send to POST /places;
  // if it is already saved, `suggestion.placeId` is set and the app can use that id directly.
  //   kind "poi":     a named place (cafe, museum, ...) near the pin, with its own coordinates.
  //   kind "address": no named place there; a label for the pin itself (street / area),
  //                   with the pin's coordinates and no provider id (the user can rename it).
  // If the geocoder is down, suggestion is null, geocoderAvailable is false, nearby still works.
  reverse = async (req: Request, res: Response): Promise<Response> => {
    const { lat, lng, radiusM, lang } = req.query as unknown as ReversePlaceQuery;

    const nearbyQuery = this.placeModel.repo.createQueryBuilder("place");
    this.filterByRadius(nearbyQuery, lat, lng, radiusM / 1000);
    nearbyQuery.limit(NEARBY_LIMIT);

    const [nearby, geocoded] = await Promise.all([
      this.getManyWithDistance(nearbyQuery),
      this.cachedGeocoder(`geo:reverse:${lang ?? "default"}:${lat.toFixed(4)}:${lng.toFixed(4)}:${radiusM}`, REVERSE_CACHE_SECONDS, () =>
        reverseGeocoder({ lat, lng, radiusKm: radiusM / 1000, limit: 5, lang }),
      ),
    ]);

    let suggestion = null;
    const poi = geocoded?.find(isPointOfInterest);
    if (poi) {
      const saved = await this.placeModel.findOneBy({ provider: poi.provider, providerPlaceId: poi.providerPlaceId });
      suggestion = {
        kind: "poi" as const,
        ...withoutInternalFields(poi),
        distanceKm: distanceKm(lat, lng, poi.latitude, poi.longitude),
        placeId: saved?.id ?? null,
      };
    } else if (geocoded?.[0]) {
      // No named place near the pin: label the pin with the nearest building or street
      // (e.g. "50 Street name" for an unnamed building). A city or area node can be
      // nearest, but its name says little, so it is only used when nothing else is there.
      const isArea = (place: GeocodedPlace) => AREA_KEYS.has(place.category?.split(":")[0] ?? "");
      const { name, address, category } = geocoded.find((place) => !isArea(place)) ?? geocoded[0];
      suggestion = {
        kind: "address" as const,
        name,
        address,
        latitude: lat,
        longitude: lng,
        provider: null,
        providerPlaceId: null,
        category,
        distanceKm: 0,
        placeId: null,
      };
    }

    return successResponse(res, {
      data: { pin: { latitude: lat, longitude: lng }, suggestion, nearby, geocoderAvailable: geocoded !== null },
    });
  };

  // GET /places/lookup?q=&lat=&lng=
  // Search by name. `saved`: places already in our DB (curated ones included), best
  // name match first, then nearest (with lat/lng) or by name. `external`: geocoder
  // (OpenStreetMap) results not saved yet; send one to POST /places to save it, which
  // returns the existing row if someone saved it meanwhile.
  // If the geocoder is down, external is empty and geocoderAvailable is false.
  lookup = async (req: Request, res: Response): Promise<Response> => {
    const { q, lat, lng, limit, lang } = req.query as unknown as LookupPlacesQuery;
    const point = lat !== undefined && lng !== undefined ? { lat, lng } : null;
    const withDistance = <T extends { latitude: number; longitude: number }>(place: T) =>
      point ? { ...place, distanceKm: distanceKm(point.lat, point.lng, place.latitude, place.longitude) } : place;

    const savedQuery = this.placeModel.repo
      .createQueryBuilder("place")
      .where("place.name LIKE :name", { name: `%${this.escapeLike(q)}%` })
      .addSelect("CASE WHEN place.name LIKE :prefix THEN 0 ELSE 1 END", "name_rank")
      .setParameter("prefix", `${this.escapeLike(q)}%`)
      .orderBy("name_rank", "ASC")
      .limit(limit);
    if (point) {
      savedQuery.setParameters(point).addSelect(DISTANCE_SQL, "distance_km").addOrderBy("distance_km", "ASC");
    } else {
      savedQuery.addOrderBy("place.name", "ASC");
    }
    savedQuery.addOrderBy("place.id", "ASC");

    const pointKey = point ? `${point.lat.toFixed(2)}:${point.lng.toFixed(2)}` : "-";
    // Ask for a few extra: some may turn out to be saved already.
    const [saved, geocoded]: [PlaceWithDistance[], GeocodedPlace[] | null] = await Promise.all([
      point ? this.getManyWithDistance(savedQuery) : savedQuery.getMany(),
      this.cachedGeocoder(`geo:lookup:${lang ?? "default"}:${limit}:${pointKey}:${q.toLowerCase()}`, LOOKUP_CACHE_SECONDS, () =>
        searchGeocoder({ q, lat, lng, limit: limit + 5, lang }),
      ),
    ]);

    // Geocoder results someone already saved go to `saved` (they may be saved under
    // another name or language, so the LIKE above can miss them).
    const ids = (geocoded ?? []).map((place) => place.providerPlaceId);
    const alreadySaved = ids.length
      ? await this.placeModel.find({ where: { provider: OSM_PROVIDER, providerPlaceId: In(ids) } })
      : [];
    const savedIds = new Set(saved.map((place) => place.id));
    const savedOsmIds = new Set(alreadySaved.map((place) => place.providerPlaceId));
    for (const place of alreadySaved) {
      if (savedIds.has(place.id) || saved.length >= limit) continue;
      saved.push(withDistance(place));
    }

    // With a point, results within LOOKUP_NEAR_KM come first (in the geocoder's order),
    // then the rest: the geocoder alone still mixes in far-away famous places.
    const isNear = (place: GeocodedPlace) =>
      !point || distanceKm(point.lat, point.lng, place.latitude, place.longitude) <= LOOKUP_NEAR_KM;
    const notSaved = (geocoded ?? []).filter((place) => !savedOsmIds.has(place.providerPlaceId));
    const external = [...notSaved.filter(isNear), ...notSaved.filter((place) => !isNear(place))]
      .slice(0, limit)
      .map((place) => withDistance(withoutInternalFields(place)));

    return successResponse(res, { data: { saved, external, geocoderAvailable: geocoded !== null } });
  };

  /** Geocoder answer from Redis, or fetched and cached. null if the geocoder is unavailable. */
  private cachedGeocoder = async (
    key: string,
    ttlSeconds: number,
    fetchPlaces: () => Promise<GeocodedPlace[]>,
  ): Promise<GeocodedPlace[] | null> => {
    const cached = await cacheGet<GeocodedPlace[]>(key);
    if (cached) return cached;
    try {
      const places = await fetchPlaces();
      await cacheSet(key, places, ttlSeconds);
      return places;
    } catch (err) {
      if (err instanceof AppError && err.statusCode === 503) return null;
      throw err;
    }
  };

  /** Runs a query that selected `distance_km` and puts it on each place as distanceKm. */
  private getManyWithDistance = async (query: SelectQueryBuilder<Place>): Promise<PlaceWithDistance[]> => {
    // No joins, so each raw row lines up with the entity at the same index.
    const { entities, raw } = await query.getRawAndEntities();
    return entities.map((place, i) => ({
      ...place,
      distanceKm: Math.round(Number(raw[i].distance_km) * 1000) / 1000,
    }));
  };

  /**
   * Keeps only places within `radiusKm` of (lat, lng), selects the distance as
   * `distance_km` and orders by it, nearest first.
   * A cheap bounding box is applied first so the exact Haversine check runs on fewer rows.
   */
  private filterByRadius = (query: SelectQueryBuilder<Place>, lat: number, lng: number, radiusKm: number) => {
    // Haversine: great-circle distance in km between the search point and each place.
    const distance = DISTANCE_SQL;
    query.setParameters({ lat, lng, radiusKm });

    const latDelta = radiusKm / KM_PER_DEGREE_LAT;
    query.andWhere("place.latitude BETWEEN :minLat AND :maxLat", {
      minLat: lat - latDelta,
      maxLat: lat + latDelta,
    });

    // Longitude degrees shrink toward the poles; skip the longitude box near a pole
    // or when it would wrap around ±180°, and let the exact check handle it.
    const cosLat = Math.cos((lat * Math.PI) / 180);
    if (cosLat > 0.01) {
      const lngDelta = radiusKm / (KM_PER_DEGREE_LAT * cosLat);
      if (lng - lngDelta >= -180 && lng + lngDelta <= 180) {
        query.andWhere("place.longitude BETWEEN :minLng AND :maxLng", {
          minLng: lng - lngDelta,
          maxLng: lng + lngDelta,
        });
      }
    }

    query
      .andWhere(`${distance} <= :radiusKm`)
      .addSelect(distance, "distance_km")
      .orderBy("distance_km", "ASC")
      .addOrderBy("place.id", "ASC");
  };

  /** Escapes LIKE wildcards (MySQL's default escape character is `\`). */
  private escapeLike = (value: string): string => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

  /** MySQL duplicate-key error, as surfaced by TypeORM's QueryFailedError (mysql2 driver). */
  private isDuplicateKeyError = (err: any): boolean =>
    err?.code === "ER_DUP_ENTRY" || err?.driverError?.code === "ER_DUP_ENTRY";
}

export default new PlaceService();
