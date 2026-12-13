import { z } from "zod";
import { generalFields, idParams } from "../../common/validation";

/**
 * POST /memories/:memoryId/media is multipart/form-data: one image in the "photo" field,
 * plus optional text fields. Multipart values are always strings, so isCover is "true" / "false".
 * Everything else (type, size, checksum, storage path) comes from the file itself.
 * Runs after multer, so req.body is filled; params are checked before the upload.
 */
export const createMedia = {
  body: z.object({
    caption: z.string().trim().max(500).optional(),
    isCover: z
      .enum(["true", "false"])
      .optional()
      .transform((v) => v === "true"),
  }),
};

export const reorderMedia = {
  params: idParams("memoryId"),
  body: z.object({ mediaIds: z.array(generalFields.id).min(1) }),
};

export const updateMedia = {
  params: idParams("mediaId"),
  body: z
    .object({
      caption: z.string().trim().max(500).nullable(),
      sortOrder: z.number().int(),
    })
    .partial()
    .refine((b) => Object.keys(b).length > 0, "Provide at least one field to update"),
};

export const memoryIdParam = { params: idParams("memoryId") };
export const mediaIdParam = { params: idParams("mediaId") };

export type CreateMediaDTO = z.infer<typeof createMedia.body>;
export type ReorderMediaDTO = z.infer<typeof reorderMedia.body>;
export type UpdateMediaDTO = z.infer<typeof updateMedia.body>;
