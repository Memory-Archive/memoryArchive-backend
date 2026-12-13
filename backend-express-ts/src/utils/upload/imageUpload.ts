import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import multer from "multer";
import { BadRequestException } from "../errors/app.error";

/**
 * Local disk storage for uploaded photos, used until DAW-68 moves them to a private bucket.
 *
 * Files live in `<backend>/uploads/` (outside src, git-ignored) and are named by a new UUID,
 * never the client's file name. The DB stores the path relative to that folder,
 * e.g. "saved-places/0b6c....jpg", so moving the folder later only means changing UPLOADS_DIR.
 *
 * PRIVACY: never serve this folder as a public static directory. Files are streamed by
 * endpoints that check ownership first (see GET /saved-places/:id/cover).
 */
export const UPLOADS_DIR = path.resolve(__dirname, "../../../uploads");

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

export type ImageType = { ext: "jpg" | "png" | "webp" | "heic"; mimeType: string };

const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]);

/**
 * Detects JPEG / PNG / WebP / HEIC from the file's first bytes. The client's Content-Type
 * and file extension are ignored: both are trivial to fake.
 */
export const detectImageType = (buf: Buffer): ImageType | null => {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: "jpg", mimeType: "image/jpeg" };
  }
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { ext: "png", mimeType: "image/png" };
  }
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    return { ext: "webp", mimeType: "image/webp" };
  }
  // ISO-BMFF: [size:4]["ftyp"][major brand:4]
  if (buf.length >= 12 && buf.toString("ascii", 4, 8) === "ftyp" && HEIC_BRANDS.has(buf.toString("ascii", 8, 12))) {
    return { ext: "heic", mimeType: "image/heic" };
  }
  return null;
};

export const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
};

/**
 * multer middleware for one image in `field`, kept in memory (max 10 MB) so the
 * signature can be checked before anything touches the disk.
 * Size / extra-file errors are turned into 4xx by the global error handler.
 */
export const singleImage = (field: string) =>
  multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } }).single(field);

/** Throws 400 unless `file` is present and really is a supported image. */
export const requireImage = (file: Express.Multer.File | undefined, field: string): ImageType => {
  if (!file) throw new BadRequestException(`Attach an image in the "${field}" form field`);
  if (file.size === 0) throw new BadRequestException("The file is empty");
  const type = detectImageType(file.buffer);
  if (!type) throw new BadRequestException("Only JPEG, PNG, WebP or HEIC images are allowed");
  return type;
};

/** Writes the file under uploads/<folder>/<uuid>.<ext> and returns that relative path. */
export const saveUpload = async (buffer: Buffer, folder: string, ext: string): Promise<string> => {
  const relativePath = path.posix.join(folder, `${randomUUID()}.${ext}`);
  await mkdir(path.join(UPLOADS_DIR, folder), { recursive: true });
  await writeFile(resolveUploadPath(relativePath), buffer, { flag: "wx" });
  return relativePath;
};

/** Absolute path for a stored relative path; refuses anything that escapes UPLOADS_DIR. */
export const resolveUploadPath = (relativePath: string): string => {
  const absolute = path.resolve(UPLOADS_DIR, relativePath);
  if (!absolute.startsWith(UPLOADS_DIR + path.sep)) throw new Error(`Invalid upload path: ${relativePath}`);
  return absolute;
};

/** Best-effort delete: a missing file is fine, other failures are logged, never thrown. */
export const deleteUpload = async (relativePath: string | null | undefined): Promise<void> => {
  if (!relativePath) return;
  try {
    await rm(resolveUploadPath(relativePath), { force: true });
  } catch (err) {
    console.error(`Could not delete upload ${relativePath}`, err);
  }
};
