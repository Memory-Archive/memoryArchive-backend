import { Router } from "express";
import { authentication } from "../../middleware/authentication.middleware";
import { validation } from "../../middleware/validation.middleware";
import { singleImage } from "../../utils/upload/imageUpload";
import mediaService from "./media.service";
import * as validators from "./media.validation";

/** Mounted at /memories/:memoryId/media */
export const memoryMediaRouter = Router({ mergeParams: true });
memoryMediaRouter.get("/", validation(validators.memoryIdParam), mediaService.listForMemory);
// multipart/form-data: one image in the "photo" field (+ optional caption, isCover).
// Params are checked before the upload, the text fields after multer has parsed them.
memoryMediaRouter.post(
  "/",
  validation(validators.memoryIdParam),
  singleImage("photo"),
  validation(validators.createMedia),
  mediaService.create,
);
memoryMediaRouter.patch("/order", validation(validators.reorderMedia), mediaService.reorder);

/** Mounted at /media */
const router = Router();
router.use(authentication());

// The file itself. uploads/ is never served as a static folder; this route is the only way in.
router.get("/:mediaId/file", validation(validators.mediaIdParam), mediaService.serveFile);
router.patch("/:mediaId", validation(validators.updateMedia), mediaService.update);
router.put("/:mediaId/cover", validation(validators.mediaIdParam), mediaService.setCover);
router.delete("/:mediaId", validation(validators.mediaIdParam), mediaService.remove);

export default router;
