import type { Request, Response } from "express";
import type { FindOptionsWhere } from "typeorm";
import { DBService } from "../../DB/db.service";
import { Memory, Place, SavedPlace } from "../../DB/models";
import { currentUserId } from "../../middleware/authentication.middleware";
import { deleteImage, uploadImage } from "../../utils/cloudinary";
import { BadRequestException, ConflictException, NotFoundException } from "../../utils/errors/app.error";
import { successResponse } from "../../utils/response/success.response";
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
    const items = result.items.map((sp) => this.withFirstVisit(sp, firstVisits));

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
    const savedPlace = await this.findOwnedWithFirstVisit(id, userId);
    return successResponse(res, { status: 201, message: "Place saved", data: { savedPlace } });
  };

  // GET /saved-places/:savedPlaceId
  getById = async (req: Request, res: Response): Promise<Response> => {
    const { savedPlaceId } = req.params as { savedPlaceId: string };

    const savedPlace = await this.findOwnedWithFirstVisit(savedPlaceId, currentUserId(req));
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
    const savedPlace = await this.findOwnedWithFirstVisit(savedPlaceId, userId);
    return successResponse(res, { message: "Saved place updated", data: { savedPlace } });
  };

  // DELETE /saved-places/:savedPlaceId
  // Linked reminders are removed by the DB (reminders_saved_place_fk ON DELETE CASCADE).
  // The uploaded cover (if any) is deleted from Cloudinary after the row is gone.
  remove = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { savedPlaceId } = req.params as { savedPlaceId: string };

    const existing = await this.findCoverInfo(savedPlaceId, userId);
    const deleted = await this.savedPlaceModel.delete({ id: savedPlaceId, userId });
    if (deleted === 0) throw new NotFoundException("Saved place not found");
    await this.deleteCoverImage(existing.coverPublicId);

    return successResponse(res, { message: "Saved place removed" });
  };

  // PUT /saved-places/:savedPlaceId/cover   (multipart/form-data, one image in the "cover" field)
  // Uploaded to Cloudinary under places/<placeId>. Replaces any previous cover: the new image
  // is uploaded first, then the row points at it, then the old image is deleted, so a failure
  // part way never leaves the row pointing at a missing image.
  uploadCover = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { savedPlaceId } = req.params as { savedPlaceId: string };
    if (!req.file) throw new BadRequestException('Attach an image in the "cover" form field');

    const existing = await this.findCoverInfo(savedPlaceId, userId);
    const uploaded = await uploadImage(req.file.buffer, `places/${existing.placeId}`);

    const affected = await this.savedPlaceModel
      .update({ id: savedPlaceId, userId }, { coverPublicId: uploaded.public_id, coverUrl: uploaded.secure_url })
      .catch(async (err) => {
        await this.deleteCoverImage(uploaded.public_id);
        throw err;
      });
    if (affected === 0) {
      // Deleted between the check and the update.
      await this.deleteCoverImage(uploaded.public_id);
      throw new NotFoundException("Saved place not found");
    }
    await this.deleteCoverImage(existing.coverPublicId);

    const savedPlace = await this.findOwnedWithFirstVisit(savedPlaceId, userId);
    return successResponse(res, { message: "Cover photo updated", data: { savedPlace } });
  };

  // DELETE /saved-places/:savedPlaceId/cover
  // Removes the uploaded cover (columns and Cloudinary image). Does nothing to cover_media_id.
  removeCover = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { savedPlaceId } = req.params as { savedPlaceId: string };

    const existing = await this.findCoverInfo(savedPlaceId, userId);
    if (existing.coverPublicId) {
      await this.savedPlaceModel.update({ id: savedPlaceId, userId }, { coverPublicId: null, coverUrl: null });
      await this.deleteCoverImage(existing.coverPublicId);
    }

    const savedPlace = await this.findOwnedWithFirstVisit(savedPlaceId, userId);
    return successResponse(res, { message: "Cover photo removed", data: { savedPlace } });
  };

  /** placeId and cover public_id of one of the caller's saved places, or 404. */
  private findCoverInfo = async (id: string, userId: string) => {
    const savedPlace = await this.savedPlaceModel.findOne({
      where: { id, userId },
      select: { id: true, placeId: true, coverPublicId: true },
    });
    if (!savedPlace) throw new NotFoundException("Saved place not found");
    return savedPlace;
  };

  /**
   * Best-effort removal of a cover image that nothing points at any more: a failure only
   * leaves an orphan image on Cloudinary, so it is logged, never thrown.
   */
  private deleteCoverImage = async (publicId: string | null | undefined): Promise<void> => {
    if (!publicId) return;
    await deleteImage(publicId).catch((err) => console.error(`Could not delete Cloudinary image ${publicId}:`, err));
  };

  /** One of the caller's saved places with its `place`, or null if it isn't theirs. */
  private findOwned = (id: string, userId: string) =>
    this.savedPlaceModel.findOne({ where: { id, userId }, relations: { place: true } });

  /** findOwned + `firstVisit`, or null if it isn't theirs. */
  private findOwnedWithFirstVisit = async (id: string, userId: string) => {
    const savedPlace = await this.findOwned(id, userId);
    if (!savedPlace) return null;
    const firstVisits = await this.firstVisitsByPlace(userId, [savedPlace.placeId]);
    return this.withFirstVisit(savedPlace, firstVisits);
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

  private withFirstVisit = (savedPlace: SavedPlace, firstVisits: Map<string, string>) => ({
    ...savedPlace,
    firstVisit: firstVisits.get(savedPlace.placeId) ?? null,
  });
}

export default new SavedPlaceService();
