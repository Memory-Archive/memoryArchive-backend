import { In } from "typeorm";
import { AppDataSource } from "../../DB/DBconnection";
import { MediaAsset } from "../../DB/models";

/** Display order of a memory's media: sortOrder, then upload time, then id (stable). */
export const MEDIA_ORDER = { sortOrder: "ASC", createdAt: "ASC", id: "ASC" } as const;

/**
 * memoryId -> coverUrl (the Cloudinary secure_url) for many memories in one query.
 * The cover is the photo marked isCover; if none is marked, the first photo in display
 * order. Memories without photos are missing from the map (their coverUrl is null).
 * Audio is never a cover. Soft-deleted media are skipped by TypeORM.
 * Callers must only pass memories the viewer is allowed to read.
 */
export const loadCoverUrls = async (memoryIds: string[]): Promise<Map<string, string>> => {
  const covers = new Map<string, string>();
  if (!memoryIds.length) return covers;

  const photos = await AppDataSource.getRepository(MediaAsset).find({
    select: { id: true, memoryId: true, isCover: true, secureUrl: true },
    where: { memoryId: In([...new Set(memoryIds)]), mediaType: "photo" },
    order: { isCover: "DESC", ...MEDIA_ORDER },
  });
  // Ordered cover-first, then display order, so the first photo seen per memory wins.
  for (const photo of photos) {
    if (!covers.has(photo.memoryId)) covers.set(photo.memoryId, photo.secureUrl);
  }
  return covers;
};
