import type { Request, Response } from "express";
import path from "node:path";
import type { FindOptionsWhere } from "typeorm";
import { DBService } from "../../DB/db.service";
import { Memory, Place, SavedPlace } from "../../DB/models";
import { currentUserId } from "../../middleware/authentication.middleware";
import { ConflictException, NotFoundException } from "../../utils/errors/app.error";
import { successResponse } from "../../utils/response/success.response";
import {
  MIME_BY_EXT,
  deleteUpload,
  requireImage,
  resolveUploadPath,
  saveUpload,
} from "../../utils/upload/imageUpload";
import type { CreateSavedPlaceDTO, ListSavedPlacesQuery, UpdateSavedPlaceDTO } from "./savedPlace.validation";

/**
 * Saved places are always private to their owner; friends never see them.
 * Every query below is scoped by the caller's userId, so another user's saved place
 * gets the same 404 as an id that never existed (no 403, which would confirm it exists).
 */
class SavedPlaceService {
  private readonly savedPlaceModel = new DBService(SavedPlace);
  private readonly placeModel = new DBService(Place);
  private readonly memoryModel = new DBService(Memory);

  // GET /saved-places
  // Current user's saved places with the `place` relation, newest first.
  // Optional filters: status (planned / visited) and favourite=true|false.
  list = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { page, limit, status, favourite } = req.query as unknown as ListSavedPlacesQuery;

    const where: FindOptionsWhere<SavedPlace> = { userId };
    if (status) where.status = status;
    if (favourite !== undefined) where.isFavourite = favourite;

    const result = await this.savedPlaceModel.paginate(
      { where, relations: { place: true }, order: { createdAt: "DESC", id: "ASC" } },
      { page, limit },
    );

    // One grouped query for the whole page, not one per saved place.
    const firstVisits = await this.firstVisitsByPlace(userId, result.items.map((sp) => sp.placeId));
    const items = result.items.map((sp) => this.toResponse(req, sp, firstVisits));

    return successResponse(res, { data: { ...result, items } });
  };

  // POST /saved-places
  // 404 if the place doesn't exist, friendly 409 if the user already saved it.
  // The saved_places_user_place_key unique index still guards races; ER_DUP_ENTRY becomes a 409 globally.
  create = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { placeId, notes, targetDate, status, isFavourite, area } = req.body as CreateSavedPlaceDTO;

    const placeExists = await this.placeModel.exists({ id: placeId });
    if (!placeExists) throw new NotFoundException("Place not found");

    const alreadySaved = await this.savedPlaceModel.exists({ userId, placeId });
    if (alreadySaved) throw new ConflictException("Place is already saved");

    const { id } = await this.savedPlaceModel.create({
      userId,
      placeId,
      notes: notes ?? null,
      targetDate: targetDate ?? null,
      status,
      isFavourite,
      area: area ?? null,
    });

    // Re-read so the response has the `place` relation and the stored defaults.
    const savedPlace = await this.findOwnedWithFirstVisit(req, id, userId);
    return successResponse(res, { status: 201, message: "Place saved", data: { savedPlace } });
  };

  // GET /saved-places/:savedPlaceId
  getById = async (req: Request, res: Response): Promise<Response> => {
    const { savedPlaceId } = req.params as { savedPlaceId: string };

    const savedPlace = await this.findOwnedWithFirstVisit(req, savedPlaceId, currentUserId(req));
    if (!savedPlace) throw new NotFoundException("Saved place not found");

    return successResponse(res, { data: { savedPlace } });
  };

  // PATCH /saved-places/:savedPlaceId
  // Partial update of notes / targetDate / status / isFavourite / area. placeId can't change here:
  // the validation schema strips it, so moving a saved place means delete + create.
  // Sending null for notes, targetDate or area clears it; omitting a field leaves it unchanged.
  update = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { savedPlaceId } = req.params as { savedPlaceId: string };
    const changes = req.body as UpdateSavedPlaceDTO;

    const affected = await this.savedPlaceModel.update({ id: savedPlaceId, userId }, changes);
    if (affected === 0) throw new NotFoundException("Saved place not found");

    // Re-read so the response has the stored values, including the new updatedAt.
    const savedPlace = await this.findOwnedWithFirstVisit(req, savedPlaceId, userId);
    return successResponse(res, { message: "Saved place updated", data: { savedPlace } });
  };

  // DELETE /saved-places/:savedPlaceId
  // Linked reminders are removed by the DB (reminders_saved_place_fk ON DELETE CASCADE).
  // The uploaded cover file (if any) is deleted from disk after the row is gone.
  remove = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { savedPlaceId } = req.params as { savedPlaceId: string };

    const existing = await this.savedPlaceModel.findOne({ where: { id: savedPlaceId, userId }, select: { id: true, coverPath: true } });
    if (!existing) throw new NotFoundException("Saved place not found");

    const deleted = await this.savedPlaceModel.delete({ id: savedPlaceId, userId });
    if (deleted === 0) throw new NotFoundException("Saved place not found");
    await deleteUpload(existing.coverPath);

    return successResponse(res, { message: "Saved place removed" });
  };

  // PUT /saved-places/:savedPlaceId/cover   (multipart/form-data, one image in the "cover" field)
  // JPEG / PNG / WebP / HEIC (checked by file signature), max 10 MB. Replaces any previous
  // cover: the new file is saved first, then the row points at it, then the old file is deleted,
  // so a failure part way never leaves the row pointing at a missing file.
  uploadCover = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { savedPlaceId } = req.params as { savedPlaceId: string };

    const existing = await this.savedPlaceModel.findOne({ where: { id: savedPlaceId, userId }, select: { id: true, coverPath: true } });
    if (!existing) throw new NotFoundException("Saved place not found");

    const image = requireImage(req.file, "cover");
    const coverPath = await saveUpload(req.file!.buffer, "saved-places", image.ext);

    const affected = await this.savedPlaceModel
      .update({ id: savedPlaceId, userId }, { coverPath })
      .catch(async (err) => {
        await deleteUpload(coverPath);
        throw err;
      });
    if (affected === 0) {
      // Deleted between the check and the update.
      await deleteUpload(coverPath);
      throw new NotFoundException("Saved place not found");
    }
    if (existing.coverPath !== coverPath) await deleteUpload(existing.coverPath);

    const savedPlace = await this.findOwnedWithFirstVisit(req, savedPlaceId, userId);
    return successResponse(res, { message: "Cover photo updated", data: { savedPlace } });
  };

  // GET /saved-places/:savedPlaceId/cover
  // Streams the uploaded cover to its owner only; 404 for anyone else or when there is none.
  getCover = async (req: Request, res: Response): Promise<void> => {
    const { savedPlaceId } = req.params as { savedPlaceId: string };

    const savedPlace = await this.savedPlaceModel.findOne({
      where: { id: savedPlaceId, userId: currentUserId(req) },
      select: { id: true, coverPath: true },
    });
    if (!savedPlace?.coverPath) throw new NotFoundException("Cover photo not found");

    const ext = path.extname(savedPlace.coverPath).slice(1);
    res.setHeader("Content-Type", MIME_BY_EXT[ext] ?? "application/octet-stream");
    // The URL changes on every upload (?v=...), so the app may cache it, but only privately.
    res.setHeader("Cache-Control", "private, max-age=86400");
    // helmet defaults to same-origin; the Flutter web app runs on another origin.
    // The bearer token check above is what protects the file.
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");

    await new Promise<void>((resolve, reject) => {
      res.sendFile(resolveUploadPath(savedPlace.coverPath!), { dotfiles: "deny" }, (err) => {
        if (!err) return resolve();
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return reject(new NotFoundException("Cover photo not found"));
        reject(err);
      });
    });
  };

  // DELETE /saved-places/:savedPlaceId/cover
  // Removes the uploaded cover (row and file). Does nothing to cover_media_id.
  removeCover = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { savedPlaceId } = req.params as { savedPlaceId: string };

    const existing = await this.savedPlaceModel.findOne({ where: { id: savedPlaceId, userId }, select: { id: true, coverPath: true } });
    if (!existing) throw new NotFoundException("Saved place not found");

    if (existing.coverPath) {
      await this.savedPlaceModel.update({ id: savedPlaceId, userId }, { coverPath: null });
      await deleteUpload(existing.coverPath);
    }

    const savedPlace = await this.findOwnedWithFirstVisit(req, savedPlaceId, userId);
    return successResponse(res, { message: "Cover photo removed", data: { savedPlace } });
  };

  /** One of the caller's saved places with its `place`, or null if it isn't theirs. */
  private findOwned = (id: string, userId: string) =>
    this.savedPlaceModel.findOne({ where: { id, userId }, relations: { place: true } });

  /** findOwned + `firstVisit` + `coverUrl`, or null if it isn't theirs. */
  private findOwnedWithFirstVisit = async (req: Request, id: string, userId: string) => {
    const savedPlace = await this.findOwned(id, userId);
    if (!savedPlace) return null;
    const firstVisits = await this.firstVisitsByPlace(userId, [savedPlace.placeId]);
    return this.toResponse(req, savedPlace, firstVisits);
  };

  /**
   * placeId -> "YYYY-MM-DD" of the caller's earliest non-deleted memory at that place.
   * Only the caller's own memories count, so a friend's memory there never shows up.
   * Places with no memories are simply missing from the map.
   */
  private firstVisitsByPlace = async (userId: string, placeIds: string[]): Promise<Map<string, string>> => {
    if (placeIds.length === 0) return new Map();

    const rows = await this.memoryModel.repo
      .createQueryBuilder("m")
      .select("m.placeId", "placeId")
      // Formatted in SQL so the driver returns a plain date string, not a UTC Date object.
      .addSelect("DATE_FORMAT(MIN(m.memoryDate), '%Y-%m-%d')", "firstVisit")
      .where("m.userId = :userId", { userId })
      .andWhere("m.placeId IN (:...placeIds)", { placeIds })
      // Soft-deleted memories are excluded by TypeORM (Memory has a @DeleteDateColumn).
      .groupBy("m.placeId")
      .getRawMany<{ placeId: string; firstVisit: string }>();

    return new Map(rows.map((r) => [r.placeId, r.firstVisit]));
  };

  /**
   * API shape of a saved place: adds `firstVisit` and `coverUrl`, and hides `coverPath`
   * (a server disk path the app has no use for).
   * coverUrl is absolute and changes on every upload, so the app can cache by URL.
   * Fetching it needs the same `Authorization: Bearer` header as every other call.
   */
  private toResponse = (req: Request, savedPlace: SavedPlace, firstVisits: Map<string, string>) => {
    const { coverPath, ...rest } = savedPlace;
    const version = coverPath ? path.posix.basename(coverPath, path.posix.extname(coverPath)) : null;
    return {
      ...rest,
      firstVisit: firstVisits.get(savedPlace.placeId) ?? null,
      coverUrl: version ? `${req.protocol}://${req.get("host")}/saved-places/${savedPlace.id}/cover?v=${version}` : null,
    };
  };
}

export default new SavedPlaceService();
