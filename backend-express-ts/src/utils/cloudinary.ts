import { v2 as cloudinary, type UploadApiResponse } from "cloudinary";
import { env } from "../config/env";
import { AppError, BadRequestException } from "./errors/app.error";

cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME,
  api_key: env.CLOUDINARY_API_KEY,
  api_secret: env.CLOUDINARY_API_SECRET,
  secure: true,
});

const ROOT_FOLDER = "dawenha";

/** Uploads an image buffer. Cloudinary picks a random public_id inside the folder. */
export const uploadImage = (buffer: Buffer, folder: string): Promise<UploadApiResponse> =>
  new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        { folder: `${ROOT_FOLDER}/${folder}`, resource_type: "image", overwrite: false },
        (err, result) => {
          if (err || !result) {
            console.error("Cloudinary error:", err);
            // 4xx from Cloudinary means the file itself was rejected (e.g. not a real image).
            if (err && err.http_code >= 400 && err.http_code < 500) {
              return reject(new BadRequestException("The file could not be processed as an image"));
            }
            console.error("Cloudinary upload failed:", err);
            return reject(new AppError("Photo upload failed, please try again", 502));
          }
          resolve(result);
        },
      )
      .end(buffer);
  });

/**
 * Deletes an image and purges it from the CDN cache. An image that is already
 * gone counts as deleted, so retrying a failed removal is safe.
 */
export const deleteImage = async (publicId: string): Promise<void> => {
  const result: { result?: string } = await cloudinary.uploader.destroy(publicId, {
    resource_type: "image",
    invalidate: true,
  });
  if (result.result !== "ok" && result.result !== "not found") {
    throw new AppError("Could not delete the photo from storage, please try again", 502);
  }
};
