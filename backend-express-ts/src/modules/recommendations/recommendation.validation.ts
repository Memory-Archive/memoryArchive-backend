import { z } from "zod";
import { paginationQuery } from "../../common/validation";

/**
 * GET /recommendations
 * lat/lng are optional (send both or neither). With them every item has distanceKm;
 * radiusKm (needs lat/lng) leaves out places farther away, so the list can be shorter than limit.
 */
export const getRecommendations = {
  query: z
    .object({
      lat: z.coerce.number().min(-90).max(90).optional(),
      lng: z.coerce.number().min(-180).max(180).optional(),
      radiusKm: z.coerce.number().positive().max(2000).optional(),
      limit: z.coerce.number().int().min(1).max(50).default(10),
    })
    .refine((q) => (q.lat === undefined) === (q.lng === undefined), "lat and lng must be provided together")
    .refine((q) => q.radiusKm === undefined || q.lat !== undefined, {
      message: "radiusKm needs lat and lng",
      path: ["radiusKm"],
    }),
};

export const createFeedback = {
  body: z
    .object({
      providerPlaceId: z.string().trim().min(1).max(255),
      rating: z.number().int().min(1).max(5).nullish(),
      feedbackText: z.string().trim().max(1000).nullish(),
    })
    .refine((b) => b.rating != null || !!b.feedbackText, "Provide a rating or feedbackText"),
};

export const listFeedback = { query: paginationQuery };

export type GetRecommendationsQuery = z.infer<typeof getRecommendations.query>;
export type CreateFeedbackDTO = z.infer<typeof createFeedback.body>;
export type ListFeedbackQuery = z.infer<typeof listFeedback.query>;
