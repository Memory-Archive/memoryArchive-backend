import Redis from "ioredis";

/**
 * Optional Redis cache (REDIS_URL, e.g. redis://localhost:6379 from docker-compose).
 *
 * The cache is a speed-up only: if REDIS_URL is empty or Redis is down, reads miss and
 * writes are skipped, and the request goes on without it. Nothing here ever throws.
 */

let client: Redis | null | undefined;

const getClient = (): Redis | null => {
  if (client !== undefined) return client;

  const url = process.env.REDIS_URL;
  if (!url) {
    client = null;
    return client;
  }

  client = new Redis(url, {
    lazyConnect: true,
    // Fail fast instead of queueing commands while Redis is unreachable.
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
  });
  // Without a listener ioredis prints every reconnect error as "Unhandled error event".
  let warned = false;
  client.on("error", (err) => {
    if (!warned) console.warn(`Redis unavailable, caching is off until it's back: ${err.message}`);
    warned = true;
  });
  client.on("ready", () => {
    warned = false;
  });
  client.connect().catch(() => undefined);
  return client;
};

/** Cached JSON value, or undefined on a miss or when Redis is unavailable. */
export const cacheGet = async <T>(key: string): Promise<T | undefined> => {
  const redis = getClient();
  if (!redis || redis.status !== "ready") return undefined;
  try {
    const value = await redis.get(key);
    return value === null ? undefined : (JSON.parse(value) as T);
  } catch {
    return undefined;
  }
};

/** Stores a JSON value for `ttlSeconds`. Silently does nothing when Redis is unavailable. */
export const cacheSet = async (key: string, value: unknown, ttlSeconds: number): Promise<void> => {
  const redis = getClient();
  if (!redis || redis.status !== "ready") return;
  try {
    await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch {
    // Cache write failures are not the caller's problem.
  }
};
