import type { Request, Response } from "express";
import { In, IsNull, type SelectQueryBuilder } from "typeorm";
import { AppDataSource } from "../../DB/DBconnection";
import { DBService } from "../../DB/db.service";
import { withLockRetry } from "../../DB/lockErrors";
import { Friendship, Memory, Place, Tag, User } from "../../DB/models";
import { currentUserId } from "../../middleware/authentication.middleware";
import { BadRequestException, NotFoundException } from "../../utils/errors/app.error";
import { successResponse } from "../../utils/response/success.response";
import { loadCoverUrls } from "../media/media.view";
import { canReadMemorySql, findOwnMemory, isFriendOfOwnerSql } from "./memory.access";
import { deleteMemoryFromAi, indexMemoryInAi, searchMemoryIdsInAi, type SearchMemoriesQuery } from "./memory.ai";
import type {
  CreateMemoryDTO,
  ListMemoriesQuery,
  ListUserMemoriesQuery,
  MemoryFeedQuery,
  OnThisDayQuery,
  SetMemoryTagsDTO,
  UpdateMemoryDTO,
} from "./memory.validation";

/**
 * PRIVACY / WHO CAN SEE A MEMORY
 *
 * Visibility has exactly two levels. There is NO public option, ever:
 *   - "private": only the owner can see it.
 *   - "friends": the owner and the owner's friends can see it.
 * No public feed, no browsing strangers' memories, no "everyone" setting.
 *
 * A user can READ a memory if ANY of these is true:
 *   1. they own it (memories.user_id), or
 *   2. visibility = "friends" and they are friends with the owner, or
 *   3. it is in a collection they own or are a member of (explicit sharing).
 * Only the owner can EDIT, DELETE, change visibility, favourite, or set tags.
 * Soft-deleted memories (deleted_at IS NOT NULL) are invisible to everyone.
 *
 * The check lives in memory.access.ts (findReadableMemory / findOwnMemory).
 * Media, comments and reactions must use it too. If the check fails, return 404,
 * not 403, so nobody can tell that a private memory exists.
 *
 * Owner-only fields: `isFavourite` and `tags` are never shown to anyone but the owner.
 */
class MemoryService {
  private readonly memoryModel = new DBService(Memory);
  private readonly placeModel = new DBService(Place);
  private readonly tagModel = new DBService(Tag);
  private readonly userModel = new DBService(User);
  private readonly friendshipModel = new DBService(Friendship);

  // GET /memories  - current user's OWN memories with filters + pagination.
  list = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { page, limit, from, to, placeId, tagId, q, favourite, visibility, sort } =
      req.query as unknown as ListMemoriesQuery;

    // Query builders skip soft-deleted rows (deleted_at IS NULL) by default.
    const qb = this.memoryModel.repo
      .createQueryBuilder("m")
      .leftJoinAndSelect("m.place", "place")
      .where("m.userId = :userId", { userId });

    if (from) qb.andWhere("m.memoryDate >= :from", { from });
    if (to) qb.andWhere("m.memoryDate <= :to", { to });
    if (placeId) qb.andWhere("m.placeId = :placeId", { placeId });
    if (favourite !== undefined) qb.andWhere("m.isFavourite = :favourite", { favourite });
    if (visibility) qb.andWhere("m.visibility = :visibility", { visibility });
    // EXISTS rather than a JOIN, so a memory never appears twice and the page count stays right.
    if (tagId) {
      qb.andWhere("EXISTS (SELECT 1 FROM memory_tags mt WHERE mt.memory_id = m.id AND mt.tag_id = :tagId)", { tagId });
    }
    // Search title and description with LIKE, escaping % and _.
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
      qb.andWhere("(m.title LIKE :like OR m.description LIKE :like)", { like });
    }
    this.orderTimeline(qb, sort);

    // offset/limit (plain SQL LIMIT) is safe because the only join is many-to-one,
    // so it can't multiply rows.
    const [items, total] = await qb
      .offset((page - 1) * limit)
      .limit(limit)
      .getManyAndCount();

    const ids = items.map((m) => m.id);
    const [tagsByMemory, covers] = await Promise.all([this.loadTags(ids), loadCoverUrls(ids)]);

    return successResponse(res, {
      data: {
        items: items.map((m) => ({ ...m, coverUrl: covers.get(m.id) ?? null, tags: tagsByMemory.get(m.id) ?? [] })),
        meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
      },
    });
  };

  // POST /memories
  // placeId must exist and every tagId must belong to the user (400 otherwise).
  // The memory and its tag links are created in one transaction.
  create = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { tagIds, ...fields } = req.body as CreateMemoryDTO;
    const uniqueTagIds = [...new Set(tagIds ?? [])];

    await this.assertPlaceExists(fields.placeId);
    await this.assertOwnTags(userId, uniqueTagIds);

    // A failed transaction is rolled back as a whole, so retrying it can't save twice.
    const memoryId = await withLockRetry(() =>
      AppDataSource.transaction(async (manager) => {
        const memory = await manager.save(manager.create(Memory, { ...fields, userId }));
        if (uniqueTagIds.length) {
          await manager.createQueryBuilder().relation(Memory, "tags").of(memory.id).add(uniqueTagIds);
        }
        return memory.id;
      }),
    );

    // Not awaited: the user's response never waits for the AI service.
    void indexMemoryInAi(memoryId);

    const memory = await this.loadMemoryForViewer(userId, memoryId);
    return successResponse(res, { status: 201, message: "Memory created", data: { memory } });
  };

  // GET /memories/:memoryId  - with place, media and owner.
  // Uses the read rule (owner / friend + 'friends' / collection member); 404 otherwise.
  getById = async (req: Request, res: Response): Promise<Response> => {
    const viewerId = currentUserId(req);
    const { memoryId } = req.params as { memoryId: string };

    const memory = await this.loadMemoryForViewer(viewerId, memoryId);
    return successResponse(res, { data: { memory } });
  };

  // PATCH /memories/:memoryId  (owner only) - any memory field, including visibility and isFavourite.
  update = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { memoryId } = req.params as { memoryId: string };
    const changes = req.body as UpdateMemoryDTO;

    await findOwnMemory(userId, memoryId);
    await this.assertPlaceExists(changes.placeId);
<<<<<<< HEAD
    await this.memoryModel.update({ id: memoryId }, changes);
    void indexMemoryInAi(memoryId);
=======
    // One autocommit UPDATE, guarded by owner + not deleted, so it can't hit a memory
    // that was deleted between the check above and this write.
    const affected = await withLockRetry(() =>
      this.memoryModel.update({ id: memoryId, userId, deletedAt: IsNull() }, changes),
    );
    if (!affected) throw new NotFoundException("Memory not found");
>>>>>>> b2f9b874c76286358110057793fc369a6ff876e9

    const memory = await this.loadMemoryForViewer(userId, memoryId);
    return successResponse(res, { message: "Memory updated", data: { memory } });
  };

  // DELETE /memories/:memoryId  - soft delete (owner only).
  remove = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { memoryId } = req.params as { memoryId: string };

<<<<<<< HEAD
    await findOwnMemory(userId, memoryId);
    await this.memoryModel.softDelete({ id: memoryId });
    void deleteMemoryFromAi(memoryId);
=======
    // Owner + not-yet-deleted are part of the UPDATE itself: 0 rows means it isn't
    // the user's memory or it is already deleted (404 either way, see header).
    const affected = await withLockRetry(() =>
      this.memoryModel.softDelete({ id: memoryId, userId, deletedAt: IsNull() }),
    );
    if (!affected) throw new NotFoundException("Memory not found");
>>>>>>> b2f9b874c76286358110057793fc369a6ff876e9
    return successResponse(res, { message: "Memory deleted" });
  };

  // PUT /memories/:memoryId/tags  - replace the memory's tag set (owner only; tags must be the user's).
  setTags = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { memoryId } = req.params as { memoryId: string };
    const uniqueTagIds = [...new Set((req.body as SetMemoryTagsDTO).tagIds)];

    await findOwnMemory(userId, memoryId);
    await this.assertOwnTags(userId, uniqueTagIds);

<<<<<<< HEAD
    await AppDataSource.transaction(async (manager) => {
      const tags = manager.createQueryBuilder().relation(Memory, "tags").of(memoryId);
      const current = await tags.loadMany<Tag>();
      const currentIds = current.map((t) => t.id);
      await tags.addAndRemove(
        uniqueTagIds.filter((id) => !currentIds.includes(id)),
        currentIds.filter((id) => !uniqueTagIds.includes(id)),
      );
    });
    void indexMemoryInAi(memoryId);
=======
    await withLockRetry(() =>
      AppDataSource.transaction(async (manager) => {
        const tags = manager.createQueryBuilder().relation(Memory, "tags").of(memoryId);
        const current = await tags.loadMany<Tag>();
        const currentIds = current.map((t) => t.id);
        await tags.addAndRemove(
          uniqueTagIds.filter((id) => !currentIds.includes(id)),
          currentIds.filter((id) => !uniqueTagIds.includes(id)),
        );
      }),
    );
>>>>>>> b2f9b874c76286358110057793fc369a6ff876e9

    const memory = await this.loadMemoryForViewer(userId, memoryId);
    return successResponse(res, { message: "Tags updated", data: { memory } });
  };

  // POST /memories/:memoryId/favourite    - star your own memory.
  // DELETE /memories/:memoryId/favourite  - unstar it.
  addFavourite = async (req: Request, res: Response): Promise<Response> => this.setFavourite(req, res, true);
  removeFavourite = async (req: Request, res: Response): Promise<Response> => this.setFavourite(req, res, false);

  // GET /memories/search?q=...  - the user's OWN memories ranked by meaning (AI service).
  // The AI returns memory ids, best first. They are re-checked here (owner, not deleted)
  // and returned in the AI's order, in the same shape as GET /memories items.
  // 503 if the AI service is down (the app can fall back to GET /memories?q=...).
  search = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const { q, from, to, limit } = req.query as unknown as SearchMemoriesQuery;

    const hits = await searchMemoryIdsInAi({ userId, query: q, from, to, limit });
    const ids = hits.map((h) => h.memory_id);
    if (!ids.length) return successResponse(res, { data: { items: [] } });

    // MySQL has the final say: only the user's own, non-deleted memories.
    const found = await this.memoryModel.repo
      .createQueryBuilder("m")
      .leftJoinAndSelect("m.place", "place")
      .where("m.id IN (:...ids)", { ids })
      .andWhere("m.userId = :userId", { userId })
      .getMany();

    const byId = new Map(found.map((m) => [m.id, m]));
    const items = ids.map((id) => byId.get(id)).filter((m): m is Memory => m !== undefined);
    const tagsByMemory = await this.loadTags(items.map((m) => m.id));

    return successResponse(res, {
      data: { items: items.map((m) => ({ ...m, tags: tagsByMemory.get(m.id) ?? [] })) },
    });
  };

  // GET /memories/feed  - friends' memories with visibility = 'friends', newest first.
  // Each item has `owner` (id, username, displayName). No isFavourite, no tags.
  feed = async (req: Request, res: Response): Promise<Response> => {
    const viewerId = currentUserId(req);
    const { page, limit } = req.query as unknown as MemoryFeedQuery;

    const [items, total] = await this.memoryModel.repo
      .createQueryBuilder("m")
      .innerJoin("m.user", "owner")
      .addSelect(["owner.id", "owner.username", "owner.displayName"])
      .leftJoinAndSelect("m.place", "place")
      .where("m.visibility = 'friends'")
      .andWhere("owner.status = 'active'")
      .andWhere(isFriendOfOwnerSql("m"), { viewerId })
      .orderBy("m.createdAt", "DESC")
      .addOrderBy("m.id", "DESC")
      .offset((page - 1) * limit)
      .limit(limit)
      .getManyAndCount();

    const covers = await loadCoverUrls(items.map((m) => m.id));

    return successResponse(res, {
      data: {
        items: items.map((m) => ({ ...this.toSharedView(m), coverUrl: covers.get(m.id) ?? null })),
        meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
      },
    });
  };

  // GET /memories/on-this-day?date=YYYY-MM-DD  - the user's own memories from the same
  // month and day in earlier years. `date` is the app's local today (defaults to UTC today).
  onThisDay = async (req: Request, res: Response): Promise<Response> => {
    const userId = currentUserId(req);
    const date = (req.query as unknown as OnThisDayQuery).date ?? new Date().toISOString().slice(0, 10);
    const [year, month, day] = date.split("-").map(Number);

    const items = await this.memoryModel.repo
      .createQueryBuilder("m")
      .leftJoinAndSelect("m.place", "place")
      .where("m.userId = :userId", { userId })
      .andWhere("MONTH(m.memoryDate) = :month", { month })
      .andWhere("DAY(m.memoryDate) = :day", { day })
      // Same month and day, so "before this date" means an earlier year.
      .andWhere("m.memoryDate < :date", { date })
      .orderBy("m.memoryDate", "DESC")
      .addOrderBy("m.memoryTime", "DESC")
      .addOrderBy("m.id", "DESC")
      .getMany();

    const ids = items.map((m) => m.id);
    const [tagsByMemory, covers] = await Promise.all([this.loadTags(ids), loadCoverUrls(ids)]);

    return successResponse(res, {
      data: {
        date,
        items: items.map((m) => ({
          ...m,
          coverUrl: covers.get(m.id) ?? null,
          tags: tagsByMemory.get(m.id) ?? [],
          yearsAgo: year - Number(m.memoryDate.slice(0, 4)),
        })),
      },
    });
  };

  // GET /users/:userId/memories  - one friend's 'friends' memories (timeline order).
  // 404 if they aren't friends, or the user is disabled / deleted / doesn't exist.
  // Your own id returns all your memories (same as GET /memories without filters).
  listForUser = async (req: Request, res: Response): Promise<Response> => {
    const viewerId = currentUserId(req);
    const { userId } = req.params as { userId: string };
    const { page, limit, sort } = req.query as unknown as ListUserMemoriesQuery;
    const isSelf = userId === viewerId;

    if (!isSelf) {
      const [active, friends] = await Promise.all([
        this.userModel.exists({ id: userId, status: "active" }),
        this.friendshipModel.exists([
          { requesterId: viewerId, addresseeId: userId, status: "accepted" },
          { requesterId: userId, addresseeId: viewerId, status: "accepted" },
        ]),
      ]);
      if (!active || !friends) throw new NotFoundException("User not found");
    }

    const qb = this.memoryModel.repo
      .createQueryBuilder("m")
      .leftJoinAndSelect("m.place", "place")
      .where("m.userId = :userId", { userId });
    if (!isSelf) qb.andWhere("m.visibility = 'friends'");
    this.orderTimeline(qb, sort);

    const [items, total] = await qb
      .offset((page - 1) * limit)
      .limit(limit)
      .getManyAndCount();

    const covers = await loadCoverUrls(items.map((m) => m.id));
    let data: unknown[];
    if (isSelf) {
      const tagsByMemory = await this.loadTags(items.map((m) => m.id));
      data = items.map((m) => ({ ...m, coverUrl: covers.get(m.id) ?? null, tags: tagsByMemory.get(m.id) ?? [] }));
    } else {
      data = items.map(({ isFavourite, ...m }) => ({ ...m, coverUrl: covers.get(m.id) ?? null }));
    }

    return successResponse(res, {
      data: { items: data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } },
    });
  };

  /**
   * One memory as the viewer may see it, or 404. Includes place, live media (in sort
   * order, each with its Cloudinary `secureUrl`), `coverUrl` and owner. The owner also gets tags and
   * isFavourite; everyone else doesn't.
   */
  private loadMemoryForViewer = async (viewerId: string, memoryId: string) => {
    const memory = await this.memoryModel.repo
      .createQueryBuilder("m")
      .innerJoin("m.user", "owner")
      .addSelect(["owner.id", "owner.username", "owner.displayName"])
      .leftJoinAndSelect("m.place", "place")
      // Soft-deleted media are left out: TypeORM adds deleted_at IS NULL to the join.
      .leftJoinAndSelect("m.mediaAssets", "media")
      .where("m.id = :memoryId", { memoryId })
      .andWhere(canReadMemorySql("m"), { viewerId })
      .orderBy("media.sortOrder", "ASC")
      .addOrderBy("media.createdAt", "ASC")
      .getOne();
    if (!memory) throw new NotFoundException("Memory not found");

    const coverUrl = (await loadCoverUrls([memory.id])).get(memory.id) ?? null;

    if (memory.userId !== viewerId) return { ...this.toSharedView(memory), coverUrl };

    const { user, ...rest } = memory;
    const tags = (await this.loadTags([memory.id])).get(memory.id) ?? [];
    return { ...rest, coverUrl, owner: user, tags };
  };

  /** A memory as a non-owner sees it: `user` renamed to `owner`, isFavourite removed. */
  private toSharedView = ({ user, isFavourite, ...memory }: Memory) => ({ ...memory, owner: user });

  private setFavourite = async (req: Request, res: Response, isFavourite: boolean): Promise<Response> => {
    const userId = currentUserId(req);
    const { memoryId } = req.params as { memoryId: string };

    const affected = await withLockRetry(() =>
      this.memoryModel.update({ id: memoryId, userId, deletedAt: IsNull() }, { isFavourite }),
    );
    if (!affected) throw new NotFoundException("Memory not found");
    return successResponse(res, {
      message: isFavourite ? "Added to favourites" : "Removed from favourites",
      data: { memoryId, isFavourite },
    });
  };

  /**
   * Timeline order. id is the final tie-breaker so pages never overlap or skip rows.
   * In MySQL, NULLs sort last under DESC and first under ASC, so memories without a time
   * come after timed ones on the same day when newest-first.
   */
  private orderTimeline = (qb: SelectQueryBuilder<Memory>, sort: "newest" | "oldest") => {
    const dir = sort === "oldest" ? "ASC" : "DESC";
    qb.orderBy("m.memoryDate", dir)
      .addOrderBy("m.memoryTime", dir)
      .addOrderBy("m.createdAt", dir)
      .addOrderBy("m.id", dir);
  };

  /**
   * Tags for many memories in one query, grouped by memory id.
   * Tags are many-to-many, so they're loaded separately instead of being joined into a
   * paginated query (a join would multiply rows and break the LIMIT).
   */
  private loadTags = async (memoryIds: string[]): Promise<Map<string, Tag[]>> => {
    const tagsByMemory = new Map<string, Tag[]>();
    if (!memoryIds.length) return tagsByMemory;

    const tags = await this.tagModel.repo
      .createQueryBuilder("t")
      .innerJoin("t.memories", "tm")
      .addSelect("tm.id")
      .where("tm.id IN (:...ids)", { ids: memoryIds })
      .orderBy("t.name", "ASC")
      .getMany();
    for (const { memories, ...tag } of tags) {
      for (const { id } of memories) {
        const list = tagsByMemory.get(id) ?? [];
        list.push(tag as Tag);
        tagsByMemory.set(id, list);
      }
    }
    return tagsByMemory;
  };

  private assertPlaceExists = async (placeId: string | null | undefined) => {
    if (!placeId) return;
    if (!(await this.placeModel.exists({ id: placeId }))) throw new BadRequestException("Place not found");
  };

  /** Every id must be one of the user's own tags. `tagIds` must already be de-duplicated. */
  private assertOwnTags = async (userId: string, tagIds: string[]) => {
    if (!tagIds.length) return;
    const found = await this.tagModel.count({ id: In(tagIds), userId });
    if (found !== tagIds.length) throw new BadRequestException("One or more tags were not found");
  };
}

export default new MemoryService();
