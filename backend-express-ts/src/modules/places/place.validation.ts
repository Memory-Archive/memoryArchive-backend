import { z } from "zod";
import { generalFields, idParams, paginationQuery } from "../../common/validation";
import { GEOCODER_LANGS } from "../../utils/geocoder/photon.client";

/**
 * Providers only the server may write: "curated" places come from the AI catalog import
 * and "seed" places from demo data, and recommendations trust them. Compared
 * case-insensitively because MySQL compares provider without case.
 */
export const RESERVED_PROVIDERS = ["curated", "seed"];

export const searchPlaces = {
  query: paginationQuery.extend({
    q: z.string().trim().min(1).max(200).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    radiusKm: z.coerce.number().positive().max(500).default(5),
  }).refine((q) => (q.lat === undefined) === (q.lng === undefined), "lat and lng must be provided together"),
};

/** Find-or-create: if provider + providerPlaceId already exist, return the existing place. */
export const createPlace = {
  body: z
    .object({
      name: z.string().trim().min(1).max(200),
      address: z.string().trim().max(500).nullish(),
      latitude: generalFields.latitude,
      longitude: generalFields.longitude,
      provider: z.string().trim().max(30).nullish(),
      providerPlaceId: z.string().trim().max(255).nullish(),
    })
    .refine((b) => !b.providerPlaceId || !!b.provider, {
      message: "provider is required when providerPlaceId is set",
      path: ["provider"],
    })
    .refine((b) => !b.provider || !RESERVED_PROVIDERS.includes(b.provider.toLowerCase()), {
      message: `provider cannot be ${RESERVED_PROVIDERS.map((p) => `'${p}'`).join(" or ")}`,
      path: ["provider"],
    }),
};

const lang = z.enum(GEOCODER_LANGS).optional();

/** Pick on map: what is at this pin, plus places already saved near it. */
export const reversePlace = {
  query: z.object({
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180),
    radiusM: z.coerce.number().int().min(10).max(500).default(100),
    lang,
  }),
};

/** Search by name: saved places first, then map results not saved yet. */
export const lookupPlaces = {
  query: z
    .object({
      q: z.string().trim().min(2).max(200),
      lat: z.coerce.number().min(-90).max(90).optional(),
      lng: z.coerce.number().min(-180).max(180).optional(),
      limit: z.coerce.number().int().min(1).max(20).default(10),
      lang,
    })
    .refine((q) => (q.lat === undefined) === (q.lng === undefined), "lat and lng must be provided together"),
};

export const placeIdParam = { params: idParams("placeId") };

export type SearchPlacesQuery = z.infer<typeof searchPlaces.query>;
export type CreatePlaceDTO = z.infer<typeof createPlace.body>;
export type ReversePlaceQuery = z.infer<typeof reversePlace.query>;
export type LookupPlacesQuery = z.infer<typeof lookupPlaces.query>;