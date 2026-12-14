import type { EntityManager } from "typeorm";
import { AuthSession } from "../../DB/models";

/**
 * Logs out the user's active sessions (all of them, all but one, or just one) and returns
 * how many were logged out.
 *
 * Besides setting revoked_at, the stored refresh token hash is replaced with a value no
 * token can hash to. /auth/refresh treats a revoked token that is presented again as a
 * stolen one and logs out EVERY session of the user. Without this, the logged-out device's
 * next automatic refresh would also log out the device that logged it out (or, after a
 * password reset, the device the user just logged in on).
 *
 * Used by change password, delete account and revoke session (users module) and by
 * reset password (auth module).
 */
export const revokeSessions = async (
  manager: EntityManager,
  userId: string,
  { keepSessionId, onlySessionId }: { keepSessionId?: string; onlySessionId?: string } = {},
): Promise<number> => {
  const qb = manager
    .createQueryBuilder()
    .update(AuthSession)
    .set({ revokedAt: new Date(), refreshTokenHash: () => "CONCAT('revoked:', id)" })
    .where("user_id = :userId", { userId })
    .andWhere("revoked_at IS NULL");
  if (keepSessionId) qb.andWhere("id <> :keepSessionId", { keepSessionId });
  if (onlySessionId) qb.andWhere("id = :onlySessionId AND expires_at > :now", { onlySessionId, now: new Date() });

  const result = await qb.execute();
  return result.affected ?? 0;
};
