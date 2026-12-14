import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { loginRateLimit, signupRateLimit } from "../../middleware/rateLimit.middleware";
import { AppError } from "../../utils/errors/app.error";
import { validation } from "../../middleware/validation.middleware";
import authService from "./auth.service";
import * as validators from "./auth.validation";

const router = Router();

// Password reset sends real emails, so cap it per IP to stop inbox flooding and token guessing.
// (Login/signup limits are DAW-36, in rateLimit.middleware.ts.)
// Each call creates its own counter, so the two routes don't share one budget.
const passwordResetLimiter = (limit: number) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new AppError("Too many password reset attempts. Please try again in 15 minutes", 429)),
  });

router.post("/signup", signupRateLimit, validation(validators.signup), authService.signup);
router.post("/login", loginRateLimit, validation(validators.login), authService.login);
router.post("/refresh", validation(validators.refreshToken), authService.refresh);
router.post("/logout", validation(validators.refreshToken), authService.logout);
router.post("/forgot-password", passwordResetLimiter(5), validation(validators.forgotPassword), authService.forgotPassword);
router.post("/reset-password", passwordResetLimiter(10), validation(validators.resetPassword), authService.resetPassword);

export default router;
