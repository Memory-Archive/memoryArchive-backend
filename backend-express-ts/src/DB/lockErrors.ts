import { QueryFailedError } from "typeorm";

/**
 * Lock and write-conflict errors from TiDB (and MySQL). They are not bugs in the
 * request: another transaction holds a lock on the same rows.
 *
 *   1205  Lock wait timeout exceeded (pessimistic lock waited too long)
 *   1213  Deadlock found
 *   8022  Transaction retry failed (optimistic conflict)
 *   9004  Resolve lock timeout: another transaction still holds a lock on the row
 *         (for example a big transaction left open in the SQL editor)
 *   9007  Write conflict: two transactions changed the same row at the same time
 */
const LOCK_ERRNOS = new Set([1205, 1213, 8022, 9004, 9007]);

/** Worth retrying right away: the other transaction is usually already finished. */
const RETRYABLE_ERRNOS = new Set([1213, 8022, 9007]);

const errnoOf = (err: unknown): number | undefined => {
  if (!(err instanceof QueryFailedError)) return undefined;
  const driver = err.driverError as { errno?: number } | undefined;
  return driver?.errno;
};

export const isLockError = (err: unknown): boolean => LOCK_ERRNOS.has(errnoOf(err) ?? -1);

/**
 * Runs a write and retries it (up to `attempts` times, with a short backoff) when it
 * fails on a write conflict or deadlock. Lock timeouts (1205, 9004) are not retried:
 * the database has already waited, so they go straight to the error handler (503).
 */
export const withLockRetry = async <T>(write: () => Promise<T>, attempts = 3): Promise<T> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await write();
    } catch (err) {
      if (attempt >= attempts || !RETRYABLE_ERRNOS.has(errnoOf(err) ?? -1)) throw err;
      await new Promise((resolve) => setTimeout(resolve, 100 * attempt + Math.random() * 100));
    }
  }
};
