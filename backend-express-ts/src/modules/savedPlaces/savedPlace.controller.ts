import { Router } from "express";
import { authentication } from "../../middleware/authentication.middleware";
import { validation } from "../../middleware/validation.middleware";
import { singleImage } from "../../utils/upload/imageUpload";
import savedPlaceService from "./savedPlace.service";
import * as validators from "./savedPlace.validation";

const router = Router();
router.use(authentication());

router.get("/", validation(validators.listSavedPlaces), savedPlaceService.list);
router.post("/", validation(validators.createSavedPlace), savedPlaceService.create);
router.get("/:savedPlaceId", validation(validators.savedPlaceIdParam), savedPlaceService.getById);
router.patch("/:savedPlaceId", validation(validators.updateSavedPlace), savedPlaceService.update);
router.delete("/:savedPlaceId", validation(validators.savedPlaceIdParam), savedPlaceService.remove);

// Cover photo: multipart/form-data with one image in the "cover" field.
router.put("/:savedPlaceId/cover", validation(validators.savedPlaceIdParam), singleImage("cover"), savedPlaceService.uploadCover);
router.get("/:savedPlaceId/cover", validation(validators.savedPlaceIdParam), savedPlaceService.getCover);
router.delete("/:savedPlaceId/cover", validation(validators.savedPlaceIdParam), savedPlaceService.removeCover);

export default router;
