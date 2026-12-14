import path from "node:path";
import type { User } from "../../DB/models";

/**
 * How a user appears in API responses: `photoPath` (a path on the server's disk) is
 * removed and `photoUrl` is added. photoUrl points at GET /users/:userId/photo, which needs
 * the same `Authorization: Bearer` header as every other call. It changes on every upload
 * (?v=...), so the app may cache by URL. null when the user has no photo.
 */
export const profilePhotoUrl = (base: string, userId: string, photoPath: string | null | undefined): string | null => {
  if (!photoPath) return null;
  const version = path.posix.basename(photoPath, path.posix.extname(photoPath));
  return `${base}/users/${userId}/photo?v=${version}`;
};

export const toUserResponse = <T extends Partial<Pick<User, "id" | "photoPath">> & { id: string }>(base: string, user: T) => {
  const { photoPath, ...rest } = user;
  return { ...rest, photoUrl: profilePhotoUrl(base, user.id, photoPath) };
};
