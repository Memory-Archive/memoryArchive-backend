import type { Request, Response } from "express";
import path from "node:path";
import { Not } from "typeorm";
import { DBService } from "../../DB/db.service";
import { AuthSession, Friendship, Memory, SavedPlace, User } from "../../DB/models";
import { currentUserId } from "../../middleware/authentication.middleware";
import { ConflictException, NotFoundException, NotImplementedException, UnauthorizedException } from "../../utils/errors/app.error";
import { successResponse } from "../../utils/response/success.response";
import { MIME_BY_EXT, deleteUpload, requireImage, resolveUploadPath, saveUpload } from "../../utils/upload/imageUpload";
import { baseUrl } from "../media/media.view";
import { toUserResponse } from "./user.view";
import type { UpdateProfileDTO } from "./user.validation";

/**
 * TODO:
 *   - New: GET /users/search?q=username so people can find each other to add as friends.
 *     Return only id, username, displayName (same as a non-friend sees on a profile).
 * Friend requests / accept / remove live in the `friends` module, not here.
 * Everywhere friends are listed: hide users that are disabled or soft-deleted.
 */
class UserService {
  private readonly userModel = new DBService(User);
  private readonly sessionModel = new DBService(AuthSession);
  private readonly friendshipModel = new DBService(Friendship);
  private readonly memoryModel = new DBService(Memory);
  private readonly savedPlaceModel = new DBService(SavedPlace);

  // GET /users/me
  // authentication() already loaded the active user into req.user. passwordHash is
  // `select: false` on the entity, so it was never fetched and can't leak here.
  // counts.friends: accepted friendships. counts.pendingFriendRequests: requests sent TO me
  // that I haven't answered. Both skip the other user if they're disabled or soft-deleted.
  // counts.memories: my memories that aren't soft-deleted. counts.places: my saved places.
  // counts.years: how many different calendar years my (non-deleted) memories fall in.
  // All counts are computed in SQL, so the Profile screen never has to load full lists.
  getMe = async (req: Request, res: Response): Promise<Response> => {
    if (!req.user) throw new UnauthorizedException();
    const userId = req.user.id;

    const [friends, pendingFriendRequests, memories, places, years] = await Promise.all([
      this.countFriends(userId),
      this.friendshipModel.repo
        .createQueryBuilder("f")
        .innerJoin(User, "other", "other.id = f.requesterId")
        .where("f.status = 'pending'")
        .andWhere("f.addresseeId = :userId", { userId })
        .andWhere("other.status = 'active'")
        .getCount(),
      // countBy skips soft-deleted rows (deleted_at IS NULL) automatically.
      this.memoryModel.count({ userId }),
      this.savedPlaceModel.count({ userId }),
      this.countMemoryYears(userId),
    ]);

    return successResponse(res, {
      data: { user: toUserResponse(baseUrl(req), req.user), counts: { friends, pendingFriendRequests, memories, places, years } },
    });
  };

  // PATCH /users/me
  // Partial update of username / displayName / bio. The validation schema strips any
  // other field, so email, status, passwordHash etc. can't be changed here.
  // Sending null for displayName or bio clears it; omitting a field leaves it unchanged.
  updateMe = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const changes = req.body as UpdateProfileDTO;

    // Friendly 409 for a taken username. Excludes the caller so changing only the
    // letter case of your own name works (the column's collation is case-insensitive).
    // withDeleted: soft-deleted users still hold their username in the unique index.
    // The unique index still guards races; ER_DUP_ENTRY becomes a 409 globally.
    if (changes.username !== undefined) {
      const taken = await this.userModel.repo.exists({
        where: { username: changes.username, id: Not(userId) },
        withDeleted: true,
      });
      if (taken) throw new ConflictException("Username is already taken");
    }

    await this.userModel.update({ id: userId }, changes);

    // Re-read so the response has the stored values, including the new updatedAt.
    const user = await this.userModel.findOneBy({ id: userId });
    return successResponse(res, { message: "Profile updated", data: { user: user && toUserResponse(baseUrl(req), user) } });
  };

  // PATCH /users/me/password  - verify current password, hash new one, revoke other sessions.
  changePassword = async (req: Request, res: Response): Promise<Response> => {
    throw new NotImplementedException();
  };

  // DELETE /users/me  - soft delete (sets deleted_at) and revoke all sessions.
  // FRIENDS: friendships only CASCADE on a hard delete, so a soft-deleted user's rows stay.
  // In the same transaction, delete all friendships where they are requester or addressee,
  // otherwise they keep showing up in other people's friend lists and pending requests.
  deleteMe = async (req: Request, res: Response): Promise<Response> => {
    throw new NotImplementedException();
  };

  // GET /users/me/sessions  - active (not revoked, not expired) sessions.
  listSessions = async (req: Request, res: Response): Promise<Response> => {
    throw new NotImplementedException();
  };

  // DELETE /users/me/sessions/:sessionId  - revoke one of my sessions.
  revokeSession = async (req: Request, res: Response): Promise<Response> => {
    throw new NotImplementedException();
  };

  // GET /users/:userId  - someone's profile, depending on how the viewer is connected to them.
  //   - Anyone logged in: id, username, displayName (enough to find someone and add them).
  //   - Friends, or viewing your own profile: also bio and counts.friends.
  //   - friendship.status tells the app which button to show:
  //       none -> Add friend, request_sent -> Cancel, request_received -> Accept / Decline,
  //       friends -> Unfriend, self -> no button.
  //     friendship.id is the id the Accept / Cancel / Decline endpoints need (null if no row).
  // Their memories are NOT returned here; they come from the memories endpoints, which
  // apply the visibility rules.
  // `select` limits the query itself to public columns, so private ones (email, status,
  // lastLoginAt...) are never loaded and can't leak if the response shape changes later.
  // Disabled and soft-deleted users get the same 404 as ids that never existed.
  getPublicProfile = async (req: Request, res: Response): Promise<Response> => {
    const viewerId = currentUserId(req);
    const { userId } = req.params as { userId: string };

    const user = await this.userModel.findOne({
      where: { id: userId, status: "active" },
      select: { id: true, username: true, displayName: true, bio: true, photoPath: true },
    });
    if (!user) throw new NotFoundException("User not found");

    let friendship: { id: string | null; status: ProfileFriendshipStatus };
    if (userId === viewerId) {
      friendship = { id: null, status: "self" };
    } else {
      // At most one row per pair, in either direction.
      const row = await this.friendshipModel.findOne({
        where: [
          { requesterId: viewerId, addresseeId: userId },
          { requesterId: userId, addresseeId: viewerId },
        ],
      });
      friendship = { id: row?.id ?? null, status: this.friendshipStatusFor(row, viewerId) };
    }

    const isFriendOrSelf = friendship.status === "friends" || friendship.status === "self";
    if (!isFriendOrSelf) {
      const { id, username, displayName, photoPath } = user;
      return successResponse(res, {
        data: { user: toUserResponse(baseUrl(req), { id, username, displayName, photoPath }), friendship },
      });
    }

    const friends = await this.countFriends(userId);
    return successResponse(res, { data: { user: toUserResponse(baseUrl(req), user), friendship, counts: { friends } } });
  };

  // PUT /users/me/photo   (multipart/form-data, one image in the "photo" field)
  // JPEG / PNG / WebP / HEIC (checked by file signature), max 10 MB. Same order as the
  // saved place cover: save the new file, point the row at it, then delete the old file,
  // so a failure part way never leaves the row pointing at a missing file.
  uploadPhoto = async (req: Request, res: Response): Promise<Response> => {
    if (!req.user) throw new UnauthorizedException();
    const userId = req.user.id;
    const oldPath = req.user.photoPath;

    const image = requireImage(req.file, "photo");
    const photoPath = await saveUpload(req.file!.buffer, "profile-photos", image.ext);

    await this.userModel.update({ id: userId }, { photoPath }).catch(async (err) => {
      await deleteUpload(photoPath);
      throw err;
    });
    if (oldPath && oldPath !== photoPath) await deleteUpload(oldPath);

    const user = await this.userModel.findOneBy({ id: userId });
    return successResponse(res, { message: "Profile photo updated", data: { user: user && toUserResponse(baseUrl(req), user) } });
  };

  // DELETE /users/me/photo  - removes the photo (column and file). Fine if there was none.
  removePhoto = async (req: Request, res: Response): Promise<Response> => {
    if (!req.user) throw new UnauthorizedException();
    const userId = req.user.id;

    if (req.user.photoPath) {
      await this.userModel.update({ id: userId }, { photoPath: null });
      await deleteUpload(req.user.photoPath);
    }

    const user = await this.userModel.findOneBy({ id: userId });
    return successResponse(res, { message: "Profile photo removed", data: { user: user && toUserResponse(baseUrl(req), user) } });
  };

  // GET /users/:userId/photo
  // Streams someone's profile photo to any logged-in user, like username and displayName
  // on GET /users/:userId. Disabled / deleted users and users without a photo get 404.
  getPhoto = async (req: Request, res: Response): Promise<void> => {
    const { userId } = req.params as { userId: string };

    const user = await this.userModel.findOne({ where: { id: userId, status: "active" }, select: { id: true, photoPath: true } });
    if (!user?.photoPath) throw new NotFoundException("Profile photo not found");

    const ext = path.extname(user.photoPath).slice(1);
    res.setHeader("Content-Type", MIME_BY_EXT[ext] ?? "application/octet-stream");
    // The URL changes on every upload (?v=...), so the app may cache it, but only privately.
    res.setHeader("Cache-Control", "private, max-age=86400");
    // helmet defaults to same-origin; the Flutter web app runs on another origin.
    // The bearer token check is what protects the file.
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");

    await new Promise<void>((resolve, reject) => {
      res.sendFile(resolveUploadPath(user.photoPath!), { dotfiles: "deny" }, (err) => {
        if (!err) return resolve();
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return reject(new NotFoundException("Profile photo not found"));
        reject(err);
      });
    });
  };

  /** Accepted friendships of `userId`, skipping friends who are disabled or soft-deleted. */
  private countFriends = (userId: string): Promise<number> =>
    this.friendshipModel.repo
      .createQueryBuilder("f")
      // The "other" user is whichever side of the row isn't userId.
      .innerJoin(User, "other", "other.id = CASE WHEN f.requesterId = :userId THEN f.addresseeId ELSE f.requesterId END")
      .where("f.status = 'accepted'")
      .andWhere("(f.requesterId = :userId OR f.addresseeId = :userId)", { userId })
      // Soft-deleted users are already excluded: TypeORM adds deleted_at IS NULL to the join.
      .andWhere("other.status = 'active'")
      .getCount();

  /** Number of distinct calendar years that `userId`'s non-deleted memories fall in. */
  private countMemoryYears = async (userId: string): Promise<number> => {
    const row = await this.memoryModel.repo
      .createQueryBuilder("m")
      .select("COUNT(DISTINCT YEAR(m.memoryDate))", "years")
      // TypeORM adds `deleted_at IS NULL` itself (Memory has a @DeleteDateColumn).
      .where("m.userId = :userId", { userId })
      .getRawOne<{ years: string | number }>();
    return Number(row?.years ?? 0);
  };

  private friendshipStatusFor =(row: Friendship | null, viewerId: string): ProfileFriendshipStatus => {
    if (!row) return "none";
    if (row.status === "accepted") return "friends";
    return row.requesterId === viewerId ? "request_sent" : "request_received";
  };
}

type ProfileFriendshipStatus = "none" | "request_sent" | "request_received" | "friends" | "self";

export default new UserService();
