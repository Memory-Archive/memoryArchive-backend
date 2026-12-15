/**
 * Shared connection to the AI service (separate Python service, memoryArchive-ai).
 *
 * Express is the only caller. Every request carries X-Internal-Key.
 * Settings come from .env:
 *   AI_SERVICE_URL   e.g. http://localhost:8000
 *   AI_INTERNAL_KEY  same value as INTERNAL_API_KEY in the AI service's .env
 * If AI_INTERNAL_KEY is empty, AI features are off (search and recommendations answer 503).
 */

const TIMEOUT_MS = 5000;

export const aiUrl = (): string => process.env.AI_SERVICE_URL || "http://localhost:8000";
export const aiKey = (): string => process.env.AI_INTERNAL_KEY || "";

export const callAi = (path: string, init: RequestInit): Promise<Response> =>
  fetch(`${aiUrl()}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", "X-Internal-Key": aiKey() },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
