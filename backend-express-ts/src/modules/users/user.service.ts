import type { Request, Response } from "express";
import { IsNull, MoreThan, Not } from "typeorm";
import { AppDataSource } from "../../DB/DBconnection";
import { DBService } from "../../DB/db.service";
import { AuthSession, Friendship, Memory, SavedPlace, User } from "../../DB/models";
import { currentUserId } from "../../middleware/authentication.middleware";
import { deleteImage, uploadImage } from "../../utils/cloudinary";
import { BadRequestException, ConflictException, NotFoundException, UnauthorizedException } from "../../utils/errors/app.error";
import { successResponse } from "../../utils/response/success.response";
import { hashPassword, verifyPassword } from "../../utils/security/hash";
import { revokeSessions } from "../../utils/security/sessions";
import type { ChangePasswordDTO, DeleteAccountDTO, UpdateProfileDTO } from "./user.validation";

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
      data: { user: req.user, counts: { friends, pendingFriendRequests, memories, places, years } },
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
    return successResponse(res, { message: "Profile updated", data: { user } });
  };

  // PATCH /users/me/password  - body { currentPassword, newPassword } (8-128, must differ).
  // 401 if currentPassword is wrong. Saves the new hash and logs out every other session;
  // the session making this call stays logged in.
  changePassword = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { currentPassword, newPassword } = req.body as ChangePasswordDTO;

    await this.checkPassword(userId, currentPassword, "Current password is incorrect");

    const passwordHash = await hashPassword(newPassword);
    await AppDataSource.transaction(async (manager) => {
      await manager.update(User, { id: userId }, { passwordHash });
      await revokeSessions(manager, userId, { keepSessionId: req.authSession?.id });
    });

    return successResponse(res, { message: "Password changed" });
  };

  // DELETE /users/me  - body { password }; 401 if wrong.
  // In one transaction: soft delete the user (sets deleted_at), revoke all their sessions and
  // delete their friendships. Friendships only CASCADE on a hard delete, so without this the
  // user would keep showing up in other people's friend lists and pending requests.
  // Their memories become unreachable: the owner can't log in any more, and with no friendships
  // left nobody passes the "friends" visibility check.
  deleteMe = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { password } = req.body as DeleteAccountDTO;

    await this.checkPassword(userId, password, "Password is incorrect");

    await AppDataSource.transaction(async (manager) => {
      await manager.softDelete(User, { id: userId });
      await revokeSessions(manager, userId);
      await manager
        .createQueryBuilder()
        .delete()
        .from(Friendship)
        .where("requester_id = :userId OR addressee_id = :userId", { userId })
        .execute();
    });

    return successResponse(res, { message: "Account deleted" });
  };

  // GET /users/me/sessions  - my active (not revoked, not expired) sessions, newest first.
  // Each /auth/refresh replaces the session row with a new one (rotation), so a row's
  // createdAt is the last time that device logged in or refreshed: it is returned as
  // lastActiveAt. isCurrent marks the session making this call.
  listSessions = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const currentSessionId = req.authSession?.id;

    const sessions = await this.sessionModel.find({
      where: { userId, revokedAt: IsNull(), expiresAt: MoreThan(new Date()) },
      order: { createdAt: "DESC" },
    });

    const items = sessions.map((s) => ({
      id: s.id,
      deviceName: s.deviceName,
      userAgent: s.userAgent,
      ipAddress: s.ipAddress,
      lastActiveAt: s.createdAt,
      expiresAt: s.expiresAt,
      isCurrent: s.id === currentSessionId,
    }));

    return successResponse(res, { data: { sessions: items } });
  };

  // DELETE /users/me/sessions/:sessionId  - log out one of my active sessions.
  // 404 if it isn't mine or is already logged out / expired. The device's next request with
  // its access token gets 401, and its refresh token stops working.
  revokeSession = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { sessionId } = req.params as { sessionId: string };

    const revoked = await revokeSessions(AppDataSource.manager, userId, { onlySessionId: sessionId });
    if (revoked === 0) throw new NotFoundException("Session not found");

    return successResponse(res, { message: "Session logged out" });
  };

  /** 401 unless `password` matches the user's stored hash. */
  private checkPassword = async (userId: string, password: string, message: string): Promise<void> => {
    // passwordHash is `select: false` on the entity, so add it explicitly.
    const user = await this.userModel.repo
      .createQueryBuilder("user")
      .addSelect("user.passwordHash")
      .where("user.id = :userId", { userId })
      .getOne();
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      throw new UnauthorizedException(message);
    }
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
      select: { id: true, username: true, displayName: true, bio: true, photoUrl: true },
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
      const { id, username, displayName, photoUrl } = user;
      return successResponse(res, { data: { user: { id, username, displayName, photoUrl }, friendship } });
    }

    const friends = await this.countFriends(userId);
    return successResponse(res, { data: { user, friendship, counts: { friends } } });
  };

  // PUT /users/me/photo   (multipart/form-data, one image in the "photo" field)
  // Uploaded to Cloudinary under profiles/<userId>. Same order as the saved place cover:
  // upload the new image, point the row at it, then delete the old image, so a failure
  // part way never leaves the row pointing at a missing image.
  uploadPhoto = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    if (!req.file) throw new BadRequestException('Attach an image in the "photo" form field');

    const oldPublicId = await this.findPhotoPublicId(userId);
    const uploaded = await uploadImage(req.file.buffer, `profiles/${userId}`);

    await this.userModel
      .update({ id: userId }, { photoPublicId: uploaded.public_id, photoUrl: uploaded.secure_url })
      .catch(async (err) => {
        await this.deletePhotoImage(uploaded.public_id);
        throw err;
      });
    await this.deletePhotoImage(oldPublicId);

    const user = await this.userModel.findOneBy({ id: userId });
    return successResponse(res, { message: "Profile photo updated", data: { user } });
  };

  // DELETE /users/me/photo  - removes the photo (columns and Cloudinary image). Fine if there was none.
  removePhoto = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);

    const publicId = await this.findPhotoPublicId(userId);
    if (publicId) {
      await this.userModel.update({ id: userId }, { photoPublicId: null, photoUrl: null });
      await this.deletePhotoImage(publicId);
    }

    const user = await this.userModel.findOneBy({ id: userId });
    return successResponse(res, { message: "Profile photo removed", data: { user } });
  };

  /** Cloudinary public_id of the user's current profile photo (not loaded on req.user). */
  private findPhotoPublicId = async (userId: string): Promise<string | null> => {
    const user = await this.userModel.findOne({ where: { id: userId }, select: { id: true, photoPublicId: true } });
    return user?.photoPublicId ?? null;
  };

  /**
   * Best-effort removal of a profile image that nothing points at any more: a failure only
   * leaves an orphan image on Cloudinary, so it is logged, never thrown.
   */
  private deletePhotoImage = async (publicId: string | null | undefined): Promise<void> => {
    if (!publicId) return;
    await deleteImage(publicId).catch((err) => console.error(`Could not delete Cloudinary image ${publicId}:`, err));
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
