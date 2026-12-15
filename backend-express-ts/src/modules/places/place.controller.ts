import { Router } from "express";
import { authentication } from "../../middleware/authentication.middleware";
import { geocoderRateLimit } from "../../middleware/rateLimit.middleware";
import { validation } from "../../middleware/validation.middleware";
import placeService from "./place.service";
import * as validators from "./place.validation";

const router = Router();
router.use(authentication());

router.get("/", validation(validators.searchPlaces), placeService.search);
router.post("/", validation(validators.createPlace), placeService.create);
// Before /:placeId so "reverse" and "lookup" aren't read as ids.
router.get("/reverse", geocoderRateLimit, validation(validators.reversePlace), placeService.reverse);
router.get("/lookup", geocoderRateLimit, validation(validators.lookupPlaces), placeService.lookup);
router.get("/:placeId", validation(validators.placeIdParam), placeService.getById);

export default router;