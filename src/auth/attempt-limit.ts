import { HttpError } from "../errors.ts";

const maxFailedAttempts = 5;
const windowMs = 15 * 60 * 1000;
// Bounds the memory. High enough that password hashing, which every counted
// attempt goes through, makes it impractical to push out a blocked key.
const maxKeys = 100_000;

/**
 * Limits wrong passwords per key, such as an employee id. A restart clears the
 * attempts.
 */
export function createAttemptLimit<Key extends string | number>() {
  // Ordered by the last `start`, the oldest first.
  const attemptTimes = new Map<Key, number[]>();

  /** Forgets keys whose attempts all expired, and the oldest above `maxKeys`. */
  function prune(now: number) {
    for (const [key, times] of attemptTimes) {
      const expired = now - (times.at(-1) ?? 0) >= windowMs;
      if (!expired && attemptTimes.size <= maxKeys) {
        break;
      }
      attemptTimes.delete(key);
    }
  }

  return {
    /**
     * Counts an attempt as failed until `reset` or `withdraw`, or throws a `429` error. Call
     * it before the password check, so that simultaneous attempts count too.
     */
    start(key: Key) {
      const now = Date.now();
      const recent = (attemptTimes.get(key) ?? []).filter(
        (time) => now - time < windowMs,
      );
      if (recent.length >= maxFailedAttempts) {
        throw new HttpError(
          429,
          "TOO_MANY_ATTEMPTS",
          "Too many failed attempts, try again later",
        );
      }
      // Deleted first, because `set` alone would keep the old position.
      attemptTimes.delete(key);
      attemptTimes.set(key, [...recent, now]);
      prune(now);
    },

    /** Forgets only the last attempt, after an error that is not its fault. */
    withdraw(key: Key) {
      const earlier = attemptTimes.get(key)?.slice(0, -1) ?? [];
      if (earlier.length > 0) {
        attemptTimes.set(key, earlier);
      } else {
        attemptTimes.delete(key);
      }
    },

    /** Forgets the attempts after a correct password. */
    reset(key: Key) {
      attemptTimes.delete(key);
    },
  };
}
