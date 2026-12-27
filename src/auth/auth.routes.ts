import express, { type RequestHandler, type Response, Router } from "express";
import { z } from "zod";
import type { AppDatabase } from "../db/database.ts";
import {
  type Employee,
  findEmployeeByUsername,
} from "../employees/employees.ts";
import { verifyPassword } from "../employees/password.ts";
import { HttpError } from "../errors.ts";
import { parseInput } from "../validation.ts";
import { createSession, findSessionEmployee } from "./sessions.ts";

/** What `requireSession` provides to the routes after it. */
export interface SessionLocals {
  employee: Employee;
}

// Does not repeat the rules for new usernames and passwords: input that breaks
// them is simply a wrong username or password.
const loginBody = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

/** Lets a request through only when it carries the token of a valid session. */
export function requireSession(
  db: AppDatabase,
): RequestHandler<unknown, unknown, unknown, unknown, SessionLocals> {
  return (req, res, next) => {
    const token = req.get("Authorization")?.match(/^Bearer +(\S+)$/i)?.[1];
    const employee = token && findSessionEmployee(db, token);
    if (!employee) {
      res.set("WWW-Authenticate", "Bearer");
      throw new HttpError(401, "UNAUTHORIZED", "Authentication required");
    }

    res.locals.employee = employee;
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
    if (!employee?.active || !passwordMatches) {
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

export function authRoutes() {
  const router = Router();

  router.get("/auth/me", (_req, res: Response<Employee, SessionLocals>) => {
    res.json(res.locals.employee);
  });

  return router;
}
