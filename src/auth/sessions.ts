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
