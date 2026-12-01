import { IsNull } from "typeorm";
import { DBService } from "../../DB/db.service";
import { Memory } from "../../DB/models";
import { NotFoundException } from "../../utils/errors/app.error";

const memoryModel = new DBService(Memory);

/**
 * SQL: is the memory's owner an accepted friend of :viewerId?
 * `alias` is the query builder alias of the memories table.
 */
export const isFriendOfOwnerSql = (alias: string) => `EXISTS (
  SELECT 1 FROM friendships f
  WHERE f.status = 'accepted'
    AND ((f.requester_id = :viewerId AND f.addressee_id = ${alias}.user_id)
      OR (f.addressee_id = :viewerId AND f.requester_id = ${alias}.user_id))
)`;

/**
 * SQL for the memory READ rule (see the header of memory.service.ts). Needs the
 * :viewerId parameter. A viewer can read a memory if:
 *   1. they own it, or
 *   2. the owner is active and not deleted, and either
 *      - visibility = 'friends' and they are friends with the owner, or
 *      - the memory is in a live collection they own or are a member of.
 * The caller's query builder already filters out soft-deleted memories.
 */
export const canReadMemorySql = (alias: string) => `(
  ${alias}.user_id = :viewerId
  OR (
    EXISTS (SELECT 1 FROM users u WHERE u.id = ${alias}.user_id AND u.status = 'active' AND u.deleted_at IS NULL)
    AND (
      (${alias}.visibility = 'friends' AND ${isFriendOfOwnerSql(alias)})
      OR EXISTS (
        SELECT 1 FROM collection_memories cm
        JOIN collections c ON c.id = cm.collection_id AND c.deleted_at IS NULL
        WHERE cm.memory_id = ${alias}.id
          AND (c.user_id = :viewerId
            OR EXISTS (SELECT 1 FROM collection_members mem WHERE mem.collection_id = c.id AND mem.user_id = :viewerId))
      )
    )
  )
)`;

/**
 * Loads a memory the viewer is allowed to read, or throws 404.
 * Use this in media, comments and reactions before reading anything of a memory.
 */
export const findReadableMemory = async (viewerId: string, memoryId: string): Promise<Memory> => {
  const memory = await memoryModel.repo
    .createQueryBuilder("m")
    .where("m.id = :memoryId", { memoryId })
    .andWhere(canReadMemorySql("m"), { viewerId })
    .getOne();
  if (!memory) throw new NotFoundException("Memory not found");
  return memory;
};

/**
 * Loads a memory the user OWNS, or throws 404 (also for other people's memories,
 * so nobody can tell they exist). Use this before any change to a memory.
 */
export const findOwnMemory = async (userId: string, memoryId: string): Promise<Memory> => {
  const memory = await memoryModel.findOneBy({ id: memoryId, userId, deletedAt: IsNull() });
  if (!memory) throw new NotFoundException("Memory not found");
  return memory;
};
