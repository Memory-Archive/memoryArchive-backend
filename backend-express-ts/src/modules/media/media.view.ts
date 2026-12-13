import type { Request } from "express";
import { In, type EntityManager } from "typeorm";
import { AppDataSource } from "../../DB/DBconnection";
import { MediaAsset } from "../../DB/models";

/**
 * How media appear in API responses.
 *
 * The app never sees `storageKey` (a path on the server's disk). Instead every media item
 * has `url`, and every memory has `coverUrl`. Both point at GET /media/:mediaId/file, which
 * needs the same `Authorization: Bearer` header as every other call and runs the memory
 * read check first. A media id never gets a different file, so the app may cache by URL.
 */

/** Absolute base URL of this server as the client reached it, e.g. "http://localhost:3000". */
export const baseUrl = (req: Request): string => `${req.protocol}://${req.get("host")}`;

export const mediaFileUrl = (base: string, mediaId: string): string => `${base}/media/${mediaId}/file`;

export type MediaResponse = Omit<MediaAsset, "storageKey" | "liveCover" | "memory" | "user"> & { url: string };

/** API shape of one media item: `storageKey` removed, `url` added. */
export const toMediaResponse = (base: string, media: MediaAsset): MediaResponse => {
  const { storageKey, liveCover, memory, user, ...rest } = media;
  return { ...rest, url: mediaFileUrl(base, media.id) };
};

/** Display order of a memory's media: sortOrder, then upload time, then id (stable). */
export const MEDIA_ORDER = { sortOrder: "ASC", createdAt: "ASC", id: "ASC" } as const;

/** A memory's live media in display order. */
export const loadMemoryMedia = (memoryId: string, manager: EntityManager = AppDataSource.manager) =>
  manager.find(MediaAsset, { where: { memoryId }, order: MEDIA_ORDER });

/**
 * memoryId -> coverUrl for many memories in one query.
 * The cover is the photo marked isCover; if none is marked, the first photo in display
 * order. Memories without photos are missing from the map (their coverUrl is null).
 * Audio is never a cover. Soft-deleted media are skipped by TypeORM.
 */
export const loadCoverUrls = async (base: string, memoryIds: string[]): Promise<Map<string, string>> => {
  const covers = new Map<string, string>();
  if (!memoryIds.length) return covers;

  const photos = await AppDataSource.getRepository(MediaAsset).find({
    select: { id: true, memoryId: true, isCover: true },
    where: { memoryId: In([...new Set(memoryIds)]), mediaType: "photo" },
    order: { isCover: "DESC", ...MEDIA_ORDER },
  });
  // Ordered cover-first, then display order, so the first photo seen per memory wins.
  for (const photo of photos) {
    if (!covers.has(photo.memoryId)) covers.set(photo.memoryId, mediaFileUrl(base, photo.id));
  }
  return covers;
};
