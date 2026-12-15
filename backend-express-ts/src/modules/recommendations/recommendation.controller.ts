import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { authentication } from "../../middleware/authentication.middleware";
import { validation } from "../../middleware/validation.middleware";
import recommendationService from "./recommendation.service";
import * as validators from "./recommendation.validation";

const router = Router();
router.use(authentication());

// Recommendations call the AI service, which is heavier than a DB query: 30 per minute.
const recommendLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });

router.get("/", recommendLimiter, validation(validators.getRecommendations), recommendationService.list);
router.get("/feedback", validation(validators.listFeedback), recommendationService.listFeedback);
router.post("/feedback", validation(validators.createFeedback), recommendationService.createFeedback);

export default router;
