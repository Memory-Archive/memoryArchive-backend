import { AppError } from "../errors/app.error";

/**
 * Geocoder client for Photon (OpenStreetMap data): https://github.com/komoot/photon
 *
 * GEOCODER_URL points at the Photon server, default the free public one at
 * https://photon.komoot.io (fair use only, no guarantees). Self-host Photon and set
 * GEOCODER_URL for heavy use. Results are OpenStreetMap data (© OpenStreetMap
 * contributors, ODbL), so the app should show that attribution near the map.
 *
 * A place from Photon is saved with provider = "osm" and providerPlaceId = OSM type + id
 * (e.g. "N123", "W456", "R789"), so POST /places dedupes it.
 */

const TIMEOUT_MS = 5000;
// Public geocoders ask for a User-Agent that names the app, not a library default.
const USER_AGENT = "Dawenha-MemoryArchive/1.0 (+https://github.com/Memory-Archive/memoryArchive-backend)";

export const OSM_PROVIDER = "osm";

/** Languages the public Photon server returns names in. "default" = local names. */
export const GEOCODER_LANGS = ["default", "en", "de", "fr"] as const;
export type GeocoderLang = (typeof GEOCODER_LANGS)[number];

/** A geocoder result in the shape POST /places accepts. */
export interface GeocodedPlace {
  name: string;
  address: string | null;
  latitude: number;
  longitude: number;
  provider: typeof OSM_PROVIDER;
  providerPlaceId: string;
  /** OSM tag, e.g. "amenity:cafe", "tourism:museum", "highway:residential". */
  category: string | null;
  /**
   * False when the OSM object has no name of its own and `name` is its street or area
   * (e.g. an unnamed building). Internal: kept so it survives the Redis cache, and
   * removed with `withoutInternalFields` before a place goes into a response.
   */
  named: boolean;
}

/** A geocoder result as the API returns it (internal fields removed). */
export const withoutInternalFields = ({ named: _named, ...place }: GeocodedPlace) => place;

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: Record<string, unknown>;
}

const geocoderUrl = (): string => (process.env.GEOCODER_URL || "https://photon.komoot.io").replace(/\/+$/, "");

const str = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

/** "12 Rainbow St, Jabal Amman, Amman, Jordan" from Photon's address fields. */
const buildAddress = (p: Record<string, unknown>): string | null => {
  const street = [str(p.housenumber), str(p.street)].filter(Boolean).join(" ");
  const parts = [street, str(p.district) ?? str(p.locality), str(p.city), str(p.state), str(p.country)];
  const seen = new Set<string>();
  const unique = parts.filter((part): part is string => {
    if (!part || seen.has(part.toLowerCase())) return false;
    seen.add(part.toLowerCase());
    return true;
  });
  return unique.length ? unique.join(", ").slice(0, 500) : null;
};

/** OSM objects that are areas or roads rather than a place someone visits. */
const NON_POI_KEYS = new Set(["highway", "place", "boundary"]);

/**
 * A named place someone visits (cafe, museum, ...). Unnamed objects, such as a building
 * labelled only by its street, are an address, not a place. `named !== false` so results
 * cached before the flag existed still count as named.
 */
export const isPointOfInterest = (place: GeocodedPlace): boolean =>
  place.named !== false && (!place.category || !NON_POI_KEYS.has(place.category.split(":")[0]!));

const toPlace = (feature: PhotonFeature): GeocodedPlace | null => {
  const p = feature.properties ?? {};
  const [longitude, latitude] = feature.geometry?.coordinates ?? [];
  const osmType = str(p.osm_type);
  const osmId = p.osm_id;
  if (typeof latitude !== "number" || typeof longitude !== "number" || !osmType || osmId === undefined) {
    return null;
  }

  const address = buildAddress(p);
  const streetName = [str(p.housenumber), str(p.street)].filter(Boolean).join(" ");
  // Unnamed objects (a house, a road) are labelled by their street or area instead.
  const name = str(p.name) ?? (streetName || str(p.district) || str(p.city) || address);
  if (!name) return null;

  const key = str(p.osm_key);
  const value = str(p.osm_value);
  return {
    name: name.slice(0, 200),
    address,
    latitude,
    longitude,
    provider: OSM_PROVIDER,
    providerPlaceId: `${osmType}${osmId}`,
    category: key ? `${key}:${value ?? ""}` : null,
    named: str(p.name) !== undefined,
  };
};

const callPhoton = async (path: string, params: Record<string, string | number | undefined>) => {
  const url = new URL(`${geocoderUrl()}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  let body: { features?: PhotonFeature[] };
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    body = (await res.json()) as { features?: PhotonFeature[] };
  } catch (err) {
    console.warn(`Geocoder ${path} failed: ${(err as Error).message}`);
    throw new AppError("Map search is unavailable right now", 503);
  }

  const places: GeocodedPlace[] = [];
  const seen = new Set<string>();
  for (const feature of body.features ?? []) {
    const place = toPlace(feature);
    if (place && !seen.has(place.providerPlaceId)) {
      seen.add(place.providerPlaceId);
      places.push(place);
    }
  }
  return places;
};

/**
 * Places matching `q`, ranked closer to (lat, lng) when given. Throws 503 if the geocoder fails.
 *
 * Photon's default location bias is weak: with more than a handful of results, famous
 * places far away (a "Rainbow" village in the US) push out nearby ones. A lower
 * location_bias_scale gives the distance more weight, and zoom 12 (city level) widens
 * the area that counts as near; the caller still re-ranks by distance.
 */
export const searchGeocoder = (params: { q: string; lat?: number; lng?: number; limit: number; lang?: GeocoderLang }) => {
  const hasPoint = params.lat !== undefined && params.lng !== undefined;
  return callPhoton("/api", {
    q: params.q,
    lat: params.lat,
    lon: params.lng,
    location_bias_scale: hasPoint ? 0.1 : undefined,
    zoom: hasPoint ? 12 : undefined,
    limit: params.limit,
    lang: params.lang && params.lang !== "default" ? params.lang : undefined,
  });
};

/** OSM objects closest to (lat, lng), nearest first. Throws 503 if the geocoder fails. */
export const reverseGeocoder = (params: { lat: number; lng: number; radiusKm: number; limit: number; lang?: GeocoderLang }) =>
  callPhoton("/reverse", {
    lat: params.lat,
    lon: params.lng,
    radius: params.radiusKm,
    limit: params.limit,
    lang: params.lang && params.lang !== "default" ? params.lang : undefined,
  });
