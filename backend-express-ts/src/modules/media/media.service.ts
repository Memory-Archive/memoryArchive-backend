import { createHash } from "node:crypto";
import type { UploadApiResponse } from "cloudinary";
import type { Request, Response } from "express";
import { IsNull } from "typeorm";
import { AppDataSource } from "../../DB/DBconnection";
import { DBService } from "../../DB/db.service";
import { MediaAsset } from "../../DB/models";
import { currentUserId } from "../../middleware/authentication.middleware";
import { BadRequestException, NotFoundException } from "../../utils/errors/app.error";
import { deleteImage, uploadImage } from "../../utils/cloudinary";
import { successResponse } from "../../utils/response/success.response";
import { withLockRetry } from "../../DB/lockErrors";
import { findOwnMemory, findReadableMemory } from "../memories/memory.access";
import type { CreateMediaDTO, ReorderMediaDTO, UpdateMediaDTO } from "./media.validation";

class MediaService {
  private readonly mediaModel = new DBService(MediaAsset);

  // PRIVACY: reading media uses the shared memory read check (owner / friend when
  // visibility = 'friends' / collection member). Changing media is owner only.
  // Photos live on Cloudinary under random public_ids; the stored secure_url is only
  // returned after the read check. Those URLs are unguessable but not access-controlled,
  // so anyone who is given one can open it until the photo is removed.

  // GET /memories/:memoryId/media  - ordered by sortOrder (needs read access to the memory).
  listForMemory = async (req: Request, res: Response): Promise<Response> => {
    const viewerId = currentUserId(req);
    const { memoryId } = req.params as { memoryId: string };

    await findReadableMemory(viewerId, memoryId);
    const items = await this.listLive(memoryId);
    return successResponse(res, { data: { items } });
  };

  // POST /memories/:memoryId/media  (memory owner only), multipart with 1-10 images in "photo".
  // All files go to Cloudinary first (in parallel); if any upload fails, the ones that did
  // succeed are deleted again. All rows are then saved in one transaction, so either every
  // photo is saved or none is; if saving fails, every upload is deleted again.
  // Photos get consecutive sortOrders in the order they were sent, starting at sortOrder
  // (or after the existing photos). If isCover, the first photo becomes the cover: the
  // current cover is unset first in the same transaction (unique live_cover index).
  create = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { memoryId } = req.params as { memoryId: string };
    const { caption: captions, sortOrder, isCover } = req.body as CreateMediaDTO;
    // upload.array() gives an array; the object form only exists for upload.fields().
    const files = Array.isArray(req.files) ? req.files : (req.files?.photo ?? []);

    if (files.length === 0) throw new BadRequestException('Attach at least one image in the "photo" form field');
    if (captions.length > files.length) {
      throw new BadRequestException(`Got ${captions.length} captions for ${files.length} photo(s); send at most one caption per photo`);
    }
    await findOwnMemory(userId, memoryId);

    const uploaded = await this.uploadAll(files, `memories/${memoryId}`);

    try {
      const items = await AppDataSource.transaction(async (manager) => {
        if (isCover) {
          await manager.update(MediaAsset, { memoryId, isCover: true, deletedAt: IsNull() }, { isCover: false });
        }

        let firstOrder = sortOrder;
        if (firstOrder === undefined) {
          const { max } = (await manager
            .createQueryBuilder(MediaAsset, "media")
            .select("MAX(media.sortOrder)", "max")
            .where("media.memoryId = :memoryId", { memoryId })
            .getRawOne<{ max: number | null }>()) ?? { max: null };
          firstOrder = max === null ? 0 : Number(max) + 1;
        }
        const start = firstOrder;

        const rows = files.map((file, index) => {
          const result = uploaded[index]!;
          return manager.create(MediaAsset, {
            memoryId,
            userId,
            storageKey: result.public_id,
            secureUrl: result.secure_url,
            originalFilename: file.originalname.slice(0, 255) || null,
            mediaType: "photo",
            mimeType: file.mimetype,
            fileSizeBytes: result.bytes || file.size,
            widthPx: result.width || null,
            heightPx: result.height || null,
            checksumSha256: createHash("sha256").update(file.buffer).digest("hex"),
            processingStatus: "ready",
            caption: captions[index] || null,
            sortOrder: start + index,
            isCover: isCover && index === 0,
          });
        });

        // Saved one by one so the rows are inserted in the order the photos were sent.
        const saved: MediaAsset[] = [];
        for (const row of rows) saved.push(await manager.save(row));
        return saved;
      });

      const message = items.length === 1 ? "Photo uploaded" : `${items.length} photos uploaded`;
      // `media` (the first photo) is kept for clients written against the single-photo response.
      return successResponse(res, { status: 201, message, data: { items, media: items[0] } });
    } catch (err) {
      await this.deleteUploads(uploaded.map((u) => u.public_id));
      throw err;
    }
  };

  // PATCH /memories/:memoryId/media/order  - set sortOrder from the array position.
  // mediaIds must list every live photo of the memory exactly once.
  reorder = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { memoryId } = req.params as { memoryId: string };
    const { mediaIds } = req.body as ReorderMediaDTO;

    await findOwnMemory(userId, memoryId);

    const requested = new Set(mediaIds);
    const live = await this.mediaModel.find({ where: { memoryId }, select: { id: true } });
    if (
      requested.size !== mediaIds.length ||
      live.length !== mediaIds.length ||
      !live.every((m) => requested.has(m.id))
    ) {
      throw new BadRequestException("mediaIds must list every photo of this memory exactly once");
    }

    await AppDataSource.transaction(async (manager) => {
      for (const [index, id] of mediaIds.entries()) {
        await manager.update(MediaAsset, { id, memoryId }, { sortOrder: index });
      }
    });

    const items = await this.listLive(memoryId);
    return successResponse(res, { message: "Photos reordered", data: { items } });
  };

  // PATCH /media/:mediaId  (owner only)
  update = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { mediaId } = req.params as { mediaId: string };
    const changes = req.body as UpdateMediaDTO;

    await this.findOwnMedia(userId, mediaId);
    await withLockRetry(() => this.mediaModel.update({ id: mediaId }, changes));

    const media = await this.findOwnMedia(userId, mediaId);
    return successResponse(res, { message: "Photo updated", data: { media } });
  };

  // PUT /media/:mediaId/cover  - make this the memory's cover (unset the old one in the same transaction).
  setCover = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { mediaId } = req.params as { mediaId: string };

    const media = await this.findOwnMedia(userId, mediaId);
    if (!media.isCover) {
      await withLockRetry(() =>
        AppDataSource.transaction(async (manager) => {
          await manager.update(
            MediaAsset,
            { memoryId: media.memoryId, isCover: true, deletedAt: IsNull() },
            { isCover: false },
          );
          await manager.update(MediaAsset, { id: mediaId }, { isCover: true });
        }),
      );
      media.isCover = true;
    }

    return successResponse(res, { message: "Cover photo set", data: { media } });
  };

  // DELETE /media/:mediaId  - deletes the file from Cloudinary, then soft-deletes the row.
  // Cloudinary goes first so a failure never leaves a "deleted" photo still online;
  // a retry is safe because an already-deleted image counts as deleted.
  remove = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { mediaId } = req.params as { mediaId: string };

    const media = await this.findOwnMedia(userId, mediaId);
    await deleteImage(media.storageKey);
    await withLockRetry(() => this.mediaModel.softDelete({ id: mediaId }));

    return successResponse(res, { message: "Photo deleted" });
  };

  /**
   * Uploads every file to Cloudinary in parallel; results are in the same order as files.
   * If any upload fails, the ones that succeeded are deleted again and the first error is thrown.
   */
  private async uploadAll(files: Express.Multer.File[], folder: string): Promise<UploadApiResponse[]> {
    const results = await Promise.allSettled(files.map((file) => uploadImage(file.buffer, folder)));
    const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (!failed) return results.map((r) => (r as PromiseFulfilledResult<UploadApiResponse>).value);

    const succeeded = results.flatMap((r) => (r.status === "fulfilled" ? [r.value.public_id] : []));
    await this.deleteUploads(succeeded);
    throw failed.reason;
  }

  /** Best-effort removal of Cloudinary uploads whose rows were never saved; failures are only logged. */
  private async deleteUploads(publicIds: string[]): Promise<void> {
    await Promise.all(
      publicIds.map((publicId) =>
        deleteImage(publicId).catch((cleanupErr) =>
          console.error(`Could not delete orphaned Cloudinary image ${publicId}:`, cleanupErr),
        ),
      ),
    );
  }

  /** Live (not soft-deleted) media of a memory in display order. */
  private listLive(memoryId: string): Promise<MediaAsset[]> {
    return this.mediaModel.find({ where: { memoryId }, order: { sortOrder: "ASC", createdAt: "ASC" } });
  }

  /**
   * Loads a live media item whose memory the user owns and has not deleted, or
   * throws 404 (also for other people's media, so nobody can tell it exists).
   */
  private async findOwnMedia(userId: string, mediaId: string): Promise<MediaAsset> {
    const media = await this.mediaModel.repo
      .createQueryBuilder("media")
      .innerJoin("media.memory", "m")
      .where("media.id = :mediaId", { mediaId })
      .andWhere("m.userId = :userId", { userId })
      .andWhere("m.deletedAt IS NULL")
      .getOne();
    if (!media) throw new NotFoundException("Photo not found");
    return media;
  }
}

export default new MediaService();
