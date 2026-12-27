import { HttpError } from "../errors.ts";

const maxFailedAttempts = 5;
const windowMs = 15 * 60 * 1000;

/** Limits wrong passwords per employee. A restart clears the attempts. */
export function createAttemptLimit() {
  const attemptTimes = new Map<number, number[]>();

  return {
    /**
     * Counts an attempt as failed until `reset`, or throws a `429` error. Call
     * it before the password check, so that simultaneous attempts count too.
     */
    start(employeeId: number) {
      const now = Date.now();
      const recent = (attemptTimes.get(employeeId) ?? []).filter(
        (time) => now - time < windowMs,
      );
      if (recent.length >= maxFailedAttempts) {
        throw new HttpError(
          429,
          "TOO_MANY_ATTEMPTS",
          "Too many failed attempts, try again later",
        );
      }
      attemptTimes.set(employeeId, [...recent, now]);
    },

    /** Forgets the attempts after a correct password. */
    reset(employeeId: number) {
      attemptTimes.delete(employeeId);
    },
  };
}
