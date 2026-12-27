import express, { type RequestHandler, type Response, Router } from "express";
import { z } from "zod";
import type { AppDatabase } from "../db/database.ts";
import {
  type Employee,
  findEmployeeByUsername,
  newPasswordSchema,
  replacePasswordHash,
} from "../employees/employees.ts";
import { hashPassword, verifyPassword } from "../employees/password.ts";
import { HttpError } from "../errors.ts";
import { parseInput } from "../validation.ts";
import { createAttemptLimit } from "./attempt-limit.ts";
import {
  createSession,
  deleteOtherSessions,
  deleteSession,
  findSessionEmployee,
} from "./sessions.ts";

/** What `requireSession` provides to the routes after it. */
export interface SessionLocals {
  employee: Employee;
  token: string;
}

// Does not repeat the rules for new usernames and passwords: input that breaks
// them is simply a wrong username or password.
const loginBody = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

const passwordBody = z.object({
  currentPassword: z.string().min(1),
  newPassword: newPasswordSchema,
});

function wrongPassword() {
  return new HttpError(403, "WRONG_PASSWORD", "Current password is wrong");
}

/** Lets a request through only when it carries the token of a valid session. */
export function requireSession(
  db: AppDatabase,
): RequestHandler<unknown, unknown, unknown, unknown, SessionLocals> {
  return (req, res, next) => {
    const token = req.get("Authorization")?.match(/^Bearer +(\S+)$/i)?.[1];
    const employee = token && findSessionEmployee(db, token);
    if (!token || !employee) {
      res.set("WWW-Authenticate", "Bearer");
      throw new HttpError(401, "UNAUTHORIZED", "Authentication required");
    }

    res.locals.employee = employee;
    res.locals.token = token;
    next();
  };
}

export function loginRoutes(db: AppDatabase) {
  const router = Router();

  router.post("/auth/login", express.json(), async (req, res) => {
    const { username, password } = parseInput(loginBody, req.body);

    const employee = findEmployeeByUsername(db, username);

    // The password is checked in every case, so that the response time does not
    // reveal which usernames exist or are deactivated.
    const passwordMatches = await verifyPassword(
      password,
      employee?.passwordHash,
    );
    // The password may have been changed during the check, which ended the
    // sessions that existed then. The old password must not start a new one.
    const passwordIsCurrent =
      findEmployeeByUsername(db, username)?.passwordHash ===
      employee?.passwordHash;
    if (!employee?.active || !passwordMatches || !passwordIsCurrent) {
      throw new HttpError(
        401,
        "INVALID_CREDENTIALS",
        "Invalid username or password",
      );
    }

    res.json({ token: createSession(db, employee.id) });
  });

  return router;
}

export function authRoutes(db: AppDatabase) {
  const router = Router();
  const attemptLimit = createAttemptLimit();

  router.get("/auth/me", (_req, res: Response<Employee, SessionLocals>) => {
    res.json(res.locals.employee);
  });

  router.post("/auth/logout", (_req, res: Response<unknown, SessionLocals>) => {
    deleteSession(db, res.locals.token);
    res.status(204).end();
  });

  router.put(
    "/auth/password",
    express.json(),
    async (req, res: Response<unknown, SessionLocals>) => {
      const { currentPassword, newPassword } = parseInput(
        passwordBody,
        req.body,
      );
      const { employee, token } = res.locals;

      attemptLimit.start(employee.id);

      const currentHash = findEmployeeByUsername(
        db,
        employee.username,
      )?.passwordHash;
      if (
        !currentHash ||
        !(await verifyPassword(currentPassword, currentHash))
      ) {
        throw wrongPassword();
      }
      attemptLimit.reset(employee.id);
      const newHash = await hashPassword(newPassword);

      db.transaction(() => {
        // Fails if another request changed the password in the meantime.
        if (!replacePasswordHash(db, employee.id, currentHash, newHash)) {
          throw wrongPassword();
        }
        deleteOtherSessions(db, employee.id, token);
      });
      res.status(204).end();
    },
  );

  return router;
}
