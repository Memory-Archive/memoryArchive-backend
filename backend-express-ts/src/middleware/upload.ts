import multer from "multer";
import { BadRequestException } from "../utils/errors/app.error";

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
]);

/**
 * Keeps the file in memory (req.file.buffer) so it can be streamed to Cloudinary.
 * Nothing is written to disk.
 */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES, files: 10 },
  fileFilter: (_req, file, callback) => {
    if (IMAGE_MIME_TYPES.has(file.mimetype)) return callback(null, true);
    callback(new BadRequestException("Only JPEG, PNG, WebP, GIF or HEIC images are allowed"));
  },
});

/** Up to 10 images in the "photo" form field (req.files). */
export const uploadPhoto = upload.array("photo", 10);

/** Exactly one image in the given form field (req.file), e.g. a cover or profile photo. */
export const uploadSingleImage = (field: string) => upload.single(field);
