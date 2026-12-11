import { z } from "zod";
import { generalFields } from "../../common/validation";
import { AppDataSource } from "../../DB/DBconnection";
import { Memory } from "../../DB/models";
import { AppError } from "../../utils/errors/app.error";

/**
 * Connection to the AI service (semantic memory search, separate Python service).
 *
 * Express is the only caller. Every request carries X-Internal-Key.
 * Settings come from .env:
 *   AI_SERVICE_URL   e.g. http://localhost:8000
 *   AI_INTERNAL_KEY  same value as INTERNAL_API_KEY in the AI service's .env
 * If AI_INTERNAL_KEY is empty, indexing is skipped and search returns 503.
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
  }),
};
export type SearchMemoriesQuery = z.infer<typeof searchMemories.query>;

const TIMEOUT_MS = 5000;

const aiUrl = (): string => process.env.AI_SERVICE_URL || "http://localhost:8000";
const aiKey = (): string => process.env.AI_INTERNAL_KEY || "";

const callAi = (path: string, init: RequestInit): Promise<Response> =>
  fetch(`${aiUrl()}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", "X-Internal-Key": aiKey() },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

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
    return data.results;
  } catch (err) {
    console.error(`AI search failed: ${(err as Error).message}`);
    throw new AppError("Search is unavailable", 503);
  }
};
