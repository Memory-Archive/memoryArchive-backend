import type { Request, Response } from "express";
import { In, IsNull, Not } from "typeorm";
import { DBService } from "../../DB/db.service";
import { Memory, Place, RecommendationFeedback, SavedPlace } from "../../DB/models";
import { currentUserId } from "../../middleware/authentication.middleware";
import { successResponse } from "../../utils/response/success.response";
import { CURATED_PROVIDER, recommendPlacesInAi, type AiRating, type AiSavedPlace } from "./recommendation.ai";
import type { CreateFeedbackDTO, GetRecommendationsQuery, ListFeedbackQuery } from "./recommendation.validation";

// The AI accepts place ids of 1-64 chars and at most 1000 saved places / ratings.
const MAX_AI_ID = 64;
const MAX_AI_ITEMS = 1000;

/**
 * Place recommendations. Only the caller's OWN data is used: their saved places,
 * the places of their memories, and their recommendation feedback. Never friends' data.
 */
class RecommendationService {
  private readonly feedbackModel = new DBService(RecommendationFeedback);
  private readonly memoryModel = new DBService(Memory);
  private readonly savedPlaceModel = new DBService(SavedPlace);
  private readonly placeModel = new DBService(Place);

  // GET /recommendations?lat=&lng=&radiusKm=&limit=
  // Sends the user's history to the AI service and returns the suggested places, best first:
  //   items: [{ place, reason, score, distanceKm? }]
  // The AI never suggests places the user saved or already rated.
  // Favourites (saved_places.is_favourite, memories.is_favourite) count as a 5-star rating.
  // 503 if the AI service is down.
  list = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { lat, lng, radiusKm, limit } = req.query as unknown as GetRecommendationsQuery;

    const { savedPlaces, ratings } = await this.buildHistory(userId);
    const recs = await recommendPlacesInAi({ savedPlaces, ratings, limit, lat, lng, radiusKm });
    if (!recs.length) return successResponse(res, { data: { items: [] } });

    // The AI answers with catalog ids; turn them into our places rows.
    const places = await this.placeModel.find({
      where: { provider: CURATED_PROVIDER, providerPlaceId: In(recs.map((r) => r.placeId)) },
    });
    const byCatalogId = new Map(places.map((p) => [p.providerPlaceId, p]));
    const missing = recs.filter((r) => !byCatalogId.has(r.placeId)).length;
    if (missing) {
      console.warn(`Recommendations: ${missing} AI place id(s) not in places. Import the curated catalog (db/changes/005).`);
    }

    const items = recs.flatMap((r) => {
      const place = byCatalogId.get(r.placeId);
      if (!place) return [];
      return [{ place, reason: r.reason, score: r.score, ...(r.distanceKm !== undefined && { distanceKm: r.distanceKm }) }];
    });
    return successResponse(res, { data: { items } });
  };

  // POST /recommendations/feedback  - rate / comment on a suggested place.
  // providerPlaceId is the place's providerPlaceId (catalog id) from GET /recommendations.
  // Ratings 1-2 push similar places down, 4-5 push them up. The newest rating for a place counts.
  createFeedback = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { providerPlaceId, rating, feedbackText } = req.body as CreateFeedbackDTO;

    const feedback = await this.feedbackModel.create({
      userId,
      providerPlaceId,
      rating: rating ?? null,
      feedbackText: feedbackText ?? null,
    });
    return successResponse(res, { status: 201, message: "Feedback saved", data: { feedback } });
  };

  // GET /recommendations/feedback  - the current user's feedback history, newest first.
  listFeedback = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { page, limit } = req.query as unknown as ListFeedbackQuery;

    const result = await this.feedbackModel.paginate(
      { where: { userId }, order: { createdAt: "DESC", id: "ASC" } },
      { page, limit },
    );
    return successResponse(res, { data: result });
  };

  /** The user's saved places + places of their memories, and their ratings, in the AI's format. */
  private async buildHistory(userId: string): Promise<{ savedPlaces: AiSavedPlace[]; ratings: AiRating[] }> {
    const [saved, memories, feedback] = await Promise.all([
      this.savedPlaceModel.find({ where: { userId }, relations: { place: true }, order: { updatedAt: "DESC" } }),
      // Soft-deleted memories are left out automatically.
      this.memoryModel.find({
        where: { userId, placeId: Not(IsNull()) },
        relations: { place: true },
        order: { memoryDate: "DESC" },
      }),
      this.feedbackModel.find({ where: { userId, rating: Not(IsNull()) }, order: { createdAt: "DESC" } }),
    ]);

    const savedPlaces = new Map<string, AiSavedPlace>();
    const ratings = new Map<string, number>();

    const aiId = (place: Place): string =>
      place.provider === CURATED_PROVIDER && place.providerPlaceId ? place.providerPlaceId : place.id;
    const addPlace = (place: Place, status: AiSavedPlace["status"], area?: string | null): string | null => {
      const id = aiId(place);
      if (id.length > MAX_AI_ID) return null;
      const existing = savedPlaces.get(id);
      if (existing) {
        if (status === "visited") existing.status = "visited";
        return id;
      }
      const entry: AiSavedPlace = { placeId: id, status };
      if (id === place.id) {
        // A place users added: the AI doesn't know it, so describe it.
        entry.name = place.name;
        const city = area || place.address;
        if (city) entry.city = city.slice(0, 100);
      }
      savedPlaces.set(id, entry);
      return id;
    };

    for (const sp of saved) {
      const id = addPlace(sp.place, sp.status === "visited" ? "visited" : "want_to_visit", sp.area);
      if (id && sp.isFavourite && sp.place.provider === CURATED_PROVIDER) ratings.set(id, 5);
    }
    for (const m of memories) {
      if (!m.place) continue;
      // A memory at a place means the user has been there.
      const id = addPlace(m.place, "visited");
      if (id && m.isFavourite && m.place.provider === CURATED_PROVIDER) ratings.set(id, 5);
    }
    // Explicit feedback wins over favourites; rows are newest first, so the first one per place counts.
    const seen = new Set<string>();
    for (const f of feedback) {
      if (f.rating == null || seen.has(f.providerPlaceId) || f.providerPlaceId.length > MAX_AI_ID) continue;
      seen.add(f.providerPlaceId);
      ratings.set(f.providerPlaceId, f.rating);
    }

    return {
      savedPlaces: [...savedPlaces.values()].slice(0, MAX_AI_ITEMS),
      ratings: [...ratings].slice(0, MAX_AI_ITEMS).map(([placeId, rating]) => ({ placeId, rating })),
    };
  }
}

export default new RecommendationService();
