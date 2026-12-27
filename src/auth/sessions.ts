import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lte, ne } from "drizzle-orm";
import type { AppDatabase } from "../db/database.ts";
import { employees, sessions } from "../db/schema.ts";
import { type Employee, employeeColumns } from "../employees/employees.ts";

const sessionLifetimeMs = 12 * 60 * 60 * 1000;

// A fast hash is enough: the token is random, so it cannot be guessed.
function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Starts a session and returns its token, of which only the hash is stored.
 * Also deletes expired sessions, because no background job does it.
 */
export function createSession(db: AppDatabase, employeeId: number) {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + sessionLifetimeMs);

  db.delete(sessions).where(lte(sessions.expiresAt, now)).run();
  db.insert(sessions)
    .values({ tokenHash: hashToken(token), employeeId, expiresAt })
    .run();

  return token;
}

/** Finds the active employee signed in with this token. */
export function findSessionEmployee(
  db: AppDatabase,
  token: string,
): Employee | undefined {
  return db
    .select(employeeColumns)
    .from(sessions)
    .innerJoin(employees, eq(sessions.employeeId, employees.id))
    .where(
      and(
        eq(sessions.tokenHash, hashToken(token)),
        gt(sessions.expiresAt, new Date()),
        eq(employees.active, true),
      ),
    )
    .get();
}

/** Ends the session with this token. */
export function deleteSession(db: AppDatabase, token: string) {
  db.delete(sessions)
    .where(eq(sessions.tokenHash, hashToken(token)))
    .run();
}

// By employee id. Memory is enough: a restart also stops the sign-ins in
// progress, which are all that this protects against.
const revocationCounts = new WeakMap<AppDatabase, Map<number, number>>();

/**
 * How many times `deleteAllSessions` ran for the employee. A sign-in compares it
 * before and after the password check, because an employee who is deactivated
 * and activated again in between looks unchanged.
 */
export function countRevocations(db: AppDatabase, employeeId: number) {
  return revocationCounts.get(db)?.get(employeeId) ?? 0;
}

/** Ends every session of the employee, and their sign-ins in progress. */
export function deleteAllSessions(db: AppDatabase, employeeId: number) {
  const counts = revocationCounts.get(db) ?? new Map<number, number>();
  counts.set(employeeId, (counts.get(employeeId) ?? 0) + 1);
  revocationCounts.set(db, counts);

  db.delete(sessions).where(eq(sessions.employeeId, employeeId)).run();
}

/** Ends every session of the employee except the one with this token. */
export function deleteOtherSessions(
  db: AppDatabase,
  employeeId: number,
  token: string,
) {
  db.delete(sessions)
    .where(
      and(
        eq(sessions.employeeId, employeeId),
        ne(sessions.tokenHash, hashToken(token)),
      ),
    )
    .run();
}
