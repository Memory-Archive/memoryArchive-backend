import { z } from "zod";
import { generalFields } from "../../common/validation";
import { AppDataSource } from "../../DB/DBconnection";
import { Memory } from "../../DB/models";
import { aiKey, callAi } from "../../utils/ai/aiClient";
import { AppError } from "../../utils/errors/app.error";

/**
 * Semantic memory search through the AI service (connection settings: utils/ai/aiClient.ts).
 *
 * indexMemoryInAi / deleteMemoryFromAi never throw: the AI being down must not
 * break saving or deleting a memory. Call them without `await` after the DB write.
 */

/** GET /memories/search query: semantic search over the user's own memories. */
export const searchMemories = {
  query: z.object({
    q: z.string().trim().min(1).max(500),
    from: generalFields.date.optional(),
    to: generalFields.date.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    // Optional override of AI_SEARCH_MIN_SCORE, handy for tuning in Postman.
    minScore: z.coerce.number().min(0).max(1).optional(),
  }),
};
export type SearchMemoriesQuery = z.infer<typeof searchMemories.query>;

const toDateString = (value: string | Date): string =>
  typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10);

/** Sends the memory's current text to the AI service (create, edit, tags changed). */
export const indexMemoryInAi = async (memoryId: string): Promise<void> => {
  if (!aiKey()) return;
  try {
    // Soft-deleted memories are skipped automatically by the query builder.
    const memory = await AppDataSource.getRepository(Memory)
      .createQueryBuilder("m")
      .leftJoinAndSelect("m.place", "place")
      .leftJoinAndSelect("m.tags", "tag")
      .leftJoinAndSelect("m.collectionMemories", "cm")
      .where("m.id = :memoryId", { memoryId })
      .getOne();
    if (!memory) return;

    const res = await callAi("/ai/memories/index", {
      method: "POST",
      body: JSON.stringify({
        memory_id: memory.id,
        owner_id: memory.userId,
        collection_ids: (memory.collectionMemories ?? []).map((cm) => cm.collectionId),
        title: memory.title,
        description: memory.description ?? null,
        place_name: memory.place?.name ?? null,
        memory_date: toDateString(memory.memoryDate),
        tags: (memory.tags ?? []).map((t) => t.name),
      }),
    });
    if (!res.ok) console.error(`AI index failed for memory ${memoryId}: HTTP ${res.status}`);
  } catch (err) {
    console.error(`AI index failed for memory ${memoryId}: ${(err as Error).message}`);
  }
};

/** Removes the memory from AI search (after soft delete). */
export const deleteMemoryFromAi = async (memoryId: string): Promise<void> => {
  if (!aiKey()) return;
  try {
    const res = await callAi(`/ai/memories/${encodeURIComponent(memoryId)}`, { method: "DELETE" });
    if (!res.ok) console.error(`AI delete failed for memory ${memoryId}: HTTP ${res.status}`);
  } catch (err) {
    console.error(`AI delete failed for memory ${memoryId}: ${(err as Error).message}`);
  }
};

export interface AiSearchHit {
  memory_id: string;
  score: number;
}

/**
 * The AI always returns the top `limit` memories, even when none of them is about the query,
 * so a search used to return every memory the user has. Keep only real matches:
 *   - score >= minScore (cosine similarity). multilingual-e5-small scores cluster high:
 *     unrelated text is usually ~0.75-0.80, real matches ~0.82+. Default 0.82
 *     (AI_SEARCH_MIN_SCORE in .env, or ?minScore= per request).
 *   - score within AI_SEARCH_MAX_GAP (default 0.06) of the best hit, so weak results
 *     under a strong match are dropped too.
 */
const numEnv = (key: string, fallback: number): number => {
  const value = Number(process.env[key]);
  return process.env[key] && Number.isFinite(value) ? value : fallback;
};
const keepRelevant = (hits: AiSearchHit[], minScore?: number): AiSearchHit[] => {
  if (!hits.length) return hits;
  const min = minScore ?? numEnv("AI_SEARCH_MIN_SCORE", 0.82);
  const maxGap = numEnv("AI_SEARCH_MAX_GAP", 0.06);
  const best = Math.max(...hits.map((h) => h.score));
  return hits.filter((h) => h.score >= min && h.score >= best - maxGap);
};

/**
 * Asks the AI service for the user's memories closest in meaning to `query`.
 * Returns memory ids, best match first. Throws 503 if the AI service can't answer.
 * Only the user's OWN memories are searched for now (no collection ids are sent).
 */
export const searchMemoryIdsInAi = async (params: {
  userId: string;
  query: string;
  from?: string;
  to?: string;
  limit: number;
  minScore?: number;
}): Promise<AiSearchHit[]> => {
  if (!aiKey()) throw new AppError("Search is unavailable", 503);
  try {
    const res = await callAi("/ai/memories/search", {
      method: "POST",
      body: JSON.stringify({
        user_id: params.userId,
        query: params.query,
        accessible_collection_ids: [],
        date_from: params.from ?? null,
        date_to: params.to ?? null,
        limit: params.limit,
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { results: AiSearchHit[] };
    return keepRelevant(data.results, params.minScore);
  } catch (err) {
    console.error(`AI search failed: ${(err as Error).message}`);
    throw new AppError("Search is unavailable", 503);
  }
};
