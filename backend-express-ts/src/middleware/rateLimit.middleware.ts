import type { Request, Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";

/**
 * Rate limits for the auth routes (DAW-36).
 *
 * Counters live in this process's memory, so they reset when the server restarts and are not
 * shared between instances. Moving them to Redis is DAW-67.
 *
 * Behind a reverse proxy, set `app.set("trust proxy", ...)` so req.ip is the client's address,
 * not the proxy's; otherwise every user shares one counter.
 */

const tooManyAttempts = (_req: Request, res: Response) =>
  res.status(429).json({ message: "Too many attempts. Try again later." });

/** IPv6 addresses are grouped by /56 subnet, so one client can't dodge the limit by rotating addresses. */
const clientIp = (req: Request): string => ipKeyGenerator(req.ip ?? "unknown");

// POST /auth/login: 5 failed tries per 15 minutes for the same IP + email.
// Only failed answers (status >= 400) count, so a user who logs in fine is never blocked,
// and one attacker can't lock out a user who logs in from another IP.
export const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    return `${clientIp(req)}|${email}`;
  },
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: tooManyAttempts,
});

// POST /auth/signup: 10 tries per hour per IP, successful or not.
export const signupRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  keyGenerator: clientIp,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: tooManyAttempts,
});

// GET /places/lookup and /places/reverse call an outside geocoder that only allows fair use.
// 60 a minute per IP is plenty for search-as-you-type with a short debounce in the app.
export const geocoderRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  keyGenerator: clientIp,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req: Request, res: Response) =>
    res.status(429).json({ message: "Too many searches. Try again in a minute." }),
});
