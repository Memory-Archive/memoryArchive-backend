import { z } from "zod";
import { generalFields, idParams } from "../../common/validation";

const caption = z.string().trim().max(500);

/**
 * POST /memories/:memoryId/media is multipart/form-data. The images come in the
 * "photo" file field, repeated once per image (1 to 10, see middleware/upload.ts);
 * everything about a file (size, type, dimensions, URL) is taken from the file and
 * Cloudinary, not the client. Form fields always arrive as strings, hence the coercion below.
 */
export const createMedia = {
  params: idParams("memoryId"),
  body: z.object({
    // One "caption" field per photo, matched by position (the first caption goes with the
    // first photo). A field repeated in the form arrives as an array, a single one as a
    // string; both are normalised to an array. Photos without a caption get none.
    caption: z
      .union([caption, z.array(caption).max(10)])
      .optional()
      .transform((value) => (value === undefined ? [] : Array.isArray(value) ? value : [value])),
    // Position of the first photo; the others follow as sortOrder + 1, + 2, ...
    // Leave out to append the photos after the existing ones.
    sortOrder: z.coerce.number().int().optional(),
    // Makes the first photo of the upload the memory's cover.
    isCover: z.stringbool().default(false),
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
