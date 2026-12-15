import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { authentication } from "../../middleware/authentication.middleware";
import { validation } from "../../middleware/validation.middleware";
import { memoryMediaRouter } from "../media/media.controller";
import commentRouter from "../comments/comment.controller";
import reactionRouter from "../reactions/reaction.controller";
import { searchMemories } from "./memory.ai";
import memoryService from "./memory.service";
import * as validators from "./memory.validation";

const router = Router();
router.use(authentication());

// Semantic search calls the AI service, which is heavier than a DB query: 30 per minute.
const searchLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });

// Fixed paths first, so "feed" / "on-this-day" aren't read as a :memoryId.
router.get("/feed", validation(validators.memoryFeed), memoryService.feed);
router.get("/on-this-day", validation(validators.onThisDay), memoryService.onThisDay);
router.get("/search", searchLimiter, validation(searchMemories), memoryService.search);

router.get("/", validation(validators.listMemories), memoryService.list);
router.post("/", validation(validators.createMemory), memoryService.create);
router.get("/:memoryId", validation(validators.memoryIdParam), memoryService.getById);
router.patch("/:memoryId", validation(validators.updateMemory), memoryService.update);
router.delete("/:memoryId", validation(validators.memoryIdParam), memoryService.remove);
router.put("/:memoryId/tags", validation(validators.setMemoryTags), memoryService.setTags);
router.post("/:memoryId/favourite", validation(validators.memoryIdParam), memoryService.addFavourite);
router.delete("/:memoryId/favourite", validation(validators.memoryIdParam), memoryService.removeFavourite);

// Nested resources (their routers use mergeParams to read :memoryId)
router.use("/:memoryId/media", memoryMediaRouter);
router.use("/:memoryId/comments", commentRouter);
router.use("/:memoryId/reactions", reactionRouter);

export default router;
