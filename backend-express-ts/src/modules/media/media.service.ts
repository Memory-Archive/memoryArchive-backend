import { createHash } from "node:crypto";
import type { Request, Response } from "express";
import { AppDataSource } from "../../DB/DBconnection";
import { DBService } from "../../DB/db.service";
import { MediaAsset, Memory } from "../../DB/models";
import { currentUserId } from "../../middleware/authentication.middleware";
import { BadRequestException, NotFoundException, NotImplementedException } from "../../utils/errors/app.error";
import { successResponse } from "../../utils/response/success.response";
import { deleteUpload, requireImage, resolveUploadPath, saveUpload } from "../../utils/upload/imageUpload";
import { canReadMemorySql, findOwnMemory, findReadableMemory } from "../memories/memory.access";
import { MEDIA_ORDER, baseUrl, loadCoverUrls, loadMemoryMedia, toMediaResponse } from "./media.view";
import type { CreateMediaDTO, ReorderMediaDTO } from "./media.validation";

class MediaService {
  private readonly mediaModel = new DBService(MediaAsset);

  // PRIVACY: reading media uses the shared memory read check (owner / friend when
  // visibility = 'friends' / collection member). Changing media is owner only.
  // Both fail with 404, never 403, so nobody can tell that a private photo exists.
  // Files live in the private uploads/ folder (never served as static files) and are only
  // reachable through GET /media/:mediaId/file, which runs the read check first.

  // GET /memories/:memoryId/media  - ordered by sortOrder (needs read access to the memory).
  listForMemory = async (req: Request, res: Response): Promise<Response> => {
    const { memoryId } = req.params as { memoryId: string };
    await findReadableMemory(currentUserId(req), memoryId);
    return successResponse(res, { data: await this.memoryMediaView(req, memoryId) });
  };

  // GET /media/:mediaId/file  - streams the file to anyone who can read its memory; 404 otherwise.
  serveFile = async (req: Request, res: Response): Promise<void> => {
    const { mediaId } = req.params as { mediaId: string };

    // The inner join also skips media of soft-deleted memories (TypeORM adds deleted_at IS NULL).
    const media = await this.mediaModel.repo
      .createQueryBuilder("media")
      .innerJoin("media.memory", "m")
      .where("media.id = :mediaId", { mediaId })
      .andWhere(canReadMemorySql("m"), { viewerId: currentUserId(req) })
      .getOne();
    if (!media) throw new NotFoundException("Media not found");

    res.setHeader("Content-Type", media.mimeType);
    // A media id always maps to the same file, so the app may cache it, but only privately.
    res.setHeader("Cache-Control", "private, max-age=86400");
    // helmet defaults to same-origin; the Flutter web app runs on another origin.
    // The bearer token + read check above is what protects the file.
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");

    await new Promise<void>((resolve, reject) => {
      res.sendFile(resolveUploadPath(media.storageKey), { dotfiles: "deny" }, (err) => {
        if (!err) return resolve();
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return reject(new NotFoundException("Media not found"));
        reject(err);
      });
    });
  };

  // POST /memories/:memoryId/media   (memory owner only; 404 for anyone else)
  // multipart/form-data: one image in the "photo" field, JPEG / PNG / WebP / HEIC (checked by
  // file signature), max 10 MB. Optional text fields: caption, isCover ("true" / "false").
  // The photo goes to the end of the memory's order. It becomes the cover if isCover is
  // "true" or the memory has no cover yet (so the first photo is always the cover).
  create = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { memoryId } = req.params as { memoryId: string };
    const { caption, isCover } = req.body as CreateMediaDTO;

    await findOwnMemory(userId, memoryId);
    const image = requireImage(req.file, "photo");
    const file = req.file!;
    const storageKey = await saveUpload(file.buffer, "memories", image.ext);

    let mediaId: string;
    try {
      mediaId = await AppDataSource.transaction(async (manager) => {
        // Locking the memory row serialises uploads to the same memory, so two at once
        // can't both take the next sortOrder or both become the cover.
        const memory = await manager.findOne(Memory, {
          select: { id: true },
          where: { id: memoryId, userId },
          lock: { mode: "pessimistic_write" },
        });
        if (!memory) throw new NotFoundException("Memory not found");

        const current = await manager.find(MediaAsset, {
          select: { id: true, sortOrder: true, isCover: true },
          where: { memoryId },
        });
        const makeCover = isCover || !current.some((m) => m.isCover);
        if (makeCover) await manager.update(MediaAsset, { memoryId, isCover: true }, { isCover: false });

        const media = await manager.save(
          manager.create(MediaAsset, {
            memoryId,
            userId,
            storageKey,
            originalFilename: file.originalname ? file.originalname.slice(0, 255) : null,
            mediaType: "photo",
            mimeType: image.mimeType,
            fileSizeBytes: file.size,
            checksumSha256: createHash("sha256").update(file.buffer).digest("hex"),
            caption: caption || null,
            sortOrder: current.length ? Math.max(...current.map((m) => m.sortOrder)) + 1 : 0,
            isCover: makeCover,
          }),
        );
        return media.id;
      });
    } catch (err) {
      // Nothing points at the file if the row wasn't saved.
      await deleteUpload(storageKey);
      throw err;
    }

    const view = await this.memoryMediaView(req, memoryId);
    return successResponse(res, {
      status: 201,
      message: "Photo uploaded",
      data: { media: view.items.find((m) => m.id === mediaId), ...view },
    });
  };

  // PATCH /memories/:memoryId/media/order  (owner only)
  // Body { mediaIds } must list every media item of the memory exactly once, in the new
  // order; sortOrder becomes the array index. Anything else is a 400, so a stale list from
  // the app can't silently leave items out of order.
  reorder = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { memoryId } = req.params as { memoryId: string };
    const { mediaIds } = req.body as ReorderMediaDTO;

    await findOwnMemory(userId, memoryId);
    if (new Set(mediaIds).size !== mediaIds.length) throw new BadRequestException("mediaIds contains duplicates");

    await AppDataSource.transaction(async (manager) => {
      const current = await manager.find(MediaAsset, {
        select: { id: true },
        where: { memoryId },
        lock: { mode: "pessimistic_write" },
      });
      const currentIds = new Set(current.map((m) => m.id));
      if (currentIds.size !== mediaIds.length || !mediaIds.every((id) => currentIds.has(id))) {
        throw new BadRequestException("mediaIds must list every media item of this memory exactly once");
      }
      for (const [sortOrder, id] of mediaIds.entries()) {
        await manager.update(MediaAsset, { id, memoryId }, { sortOrder });
      }
    });

    return successResponse(res, { message: "Media reordered", data: await this.memoryMediaView(req, memoryId) });
  };

  // PATCH /media/:mediaId  (owner only)
  update = async (req: Request, res: Response): Promise<Response> => {
    throw new NotImplementedException();
  };

  // PUT /media/:mediaId/cover  (owner only, photos only)
  // Makes this photo the memory's cover. The old cover is unset first, in the same
  // transaction, because the live_cover unique index allows one cover per memory.
  setCover = async (req: Request, res: Response): Promise<Response> => {
    const media = await this.findOwnMedia(currentUserId(req), (req.params as { mediaId: string }).mediaId);
    if (media.mediaType !== "photo") throw new BadRequestException("Only a photo can be the cover");

    if (!media.isCover) {
      await AppDataSource.transaction(async (manager) => {
        await manager.update(MediaAsset, { memoryId: media.memoryId, isCover: true }, { isCover: false });
        await manager.update(MediaAsset, { id: media.id }, { isCover: true });
      });
    }

    return successResponse(res, { message: "Cover updated", data: await this.memoryMediaView(req, media.memoryId) });
  };

  // DELETE /media/:mediaId  (owner only)
  // Deletes the row (collections / saved places pointing at it get NULL, comparisons using
  // it are removed by the DB), then the file. If it was the cover, the next photo in
  // display order becomes the cover in the same transaction.
  remove = async (req: Request, res: Response): Promise<Response> => {
    const media = await this.findOwnMedia(currentUserId(req), (req.params as { mediaId: string }).mediaId);

    await AppDataSource.transaction(async (manager) => {
      await manager.delete(MediaAsset, { id: media.id });
      if (!media.isCover) return;
      const next = await manager.findOne(MediaAsset, {
        select: { id: true },
        where: { memoryId: media.memoryId, mediaType: "photo" },
        order: MEDIA_ORDER,
      });
      if (next) await manager.update(MediaAsset, { id: next.id }, { isCover: true });
    });
    // After the commit: a failed file delete only leaves an orphan file, never a broken row.
    await deleteUpload(media.storageKey);

    return successResponse(res, { message: "Media deleted", data: await this.memoryMediaView(req, media.memoryId) });
  };

  /** A media item whose memory the user owns (memory not deleted), or 404. */
  private findOwnMedia = async (userId: string, mediaId: string): Promise<MediaAsset> => {
    const media = await this.mediaModel.repo
      .createQueryBuilder("media")
      .innerJoin("media.memory", "m")
      .where("media.id = :mediaId", { mediaId })
      .andWhere("m.userId = :userId", { userId })
      .getOne();
    if (!media) throw new NotFoundException("Media not found");
    return media;
  };

  /** `{ memoryId, coverUrl, items }`: the memory's media in display order with URLs. */
  private memoryMediaView = async (req: Request, memoryId: string) => {
    const base = baseUrl(req);
    const [media, covers] = await Promise.all([loadMemoryMedia(memoryId), loadCoverUrls(base, [memoryId])]);
    return {
      memoryId,
      coverUrl: covers.get(memoryId) ?? null,
      items: media.map((m) => toMediaResponse(base, m)),
    };
  };
}

export default new MediaService();
