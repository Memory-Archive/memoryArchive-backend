import { aiKey, callAi } from "../../utils/ai/aiClient";
import { AppError } from "../../utils/errors/app.error";

/**
 * Place recommendations from the AI service: POST /ai/places/recommend.
 * Contract: memoryArchive-ai/docs/recommendations/CONTRACT.md.
 *
 * Place ids: the AI's places catalog is imported into `places` with provider = 'curated'
 * and provider_place_id = the catalog id (db/changes/005_import_curated_places.sql).
 * A catalog place is sent by its provider_place_id; a place users added is sent by its
 * UUID plus its name/city so the model can still learn from it.
 */

/** provider value of places imported from the AI catalog. */
export const CURATED_PROVIDER = "curated";

export interface AiSavedPlace {
  placeId: string;
  status: "visited" | "want_to_visit";
  name?: string;
  city?: string;
}

export interface AiRating {
  placeId: string;
  rating: number;
}

export interface AiRecommendation {
  placeId: string;
  score: number;
  reason: string;
  distanceKm?: number;
}

/** Throws 503 if the AI service is off, down, slow (5 s) or rejects the request. */
export const recommendPlacesInAi = async (params: {
  savedPlaces: AiSavedPlace[];
  ratings: AiRating[];
  limit: number;
  lat?: number;
  lng?: number;
  radiusKm?: number;
}): Promise<AiRecommendation[]> => {
  if (!aiKey()) throw new AppError("AI is not available right now", 503);
  try {
    const res = await callAi("/ai/places/recommend", {
      method: "POST",
      body: JSON.stringify(params),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${await res.text().catch(() => "")}`);
    return (await res.json()) as AiRecommendation[];
  } catch (err) {
    console.error(`AI recommend failed: ${(err as Error).message}`);
    throw new AppError("AI is not available right now", 503);
  }
};
