import express, { type Request, Router } from "express";
import { z } from "zod";
import { requireAdministrator } from "../auth/auth.routes.ts";
import { deleteAllSessions } from "../auth/sessions.ts";
import type { AppDatabase } from "../db/database.ts";
import { HttpError } from "../errors.ts";
import { parseInput } from "../validation.ts";
import {
  createEmployee,
  type Employee,
  employeeChanges,
  employeeDetails,
  findEmployeeById,
  listEmployees,
  newPasswordSchema,
  setPasswordHash,
  updateEmployee,
} from "./employees.ts";
import { hashPassword } from "./password.ts";

const passwordBody = z.object({ password: newPasswordSchema });

/** Finds the employee whose id is in the URL or throws a `404` error. */
function getEmployee(db: AppDatabase, id: string): Employee {
  // Text that is not an id, such as `1.0`, belongs to no employee.
  const employee = /^[1-9]\d*$/.test(id)
    ? findEmployeeById(db, Number(id))
    : undefined;
  if (!employee) {
    throw new HttpError(404, "EMPLOYEE_NOT_FOUND", "Employee not found");
  }
  return employee;
}

export function employeeRoutes(db: AppDatabase) {
  const router = Router();

  router.get("/employees", requireAdministrator, (_req, res) => {
    res.json(listEmployees(db));
  });

  router.post(
    "/employees",
    requireAdministrator,
    express.json(),
    async (req, res) => {
      const details = parseInput(employeeDetails, req.body);
      res.status(201).json(await createEmployee(db, details));
    },
  );

  router.get(
    "/employees/:id",
    requireAdministrator,
    (req: Request<{ id: string }>, res) => {
      res.json(getEmployee(db, req.params.id));
    },
  );

  router.patch(
    "/employees/:id",
    requireAdministrator,
    express.json(),
    (req: Request<{ id: string }>, res) => {
      const changes = parseInput(employeeChanges, req.body);

      // Immediate, so that nothing changes between the check for another
      // administrator and the update.
      const employee = db.transaction(
        () => {
          const updated = updateEmployee(
            db,
            getEmployee(db, req.params.id),
            changes,
          );
          if (!updated.active) {
            deleteAllSessions(db, updated.id);
          }
          return updated;
        },
        { behavior: "immediate" },
      );
      res.json(employee);
    },
  );

  router.put(
    "/employees/:id/password",
    requireAdministrator,
    express.json(),
    async (req: Request<{ id: string }>, res) => {
      const { password } = parseInput(passwordBody, req.body);
      const { id } = getEmployee(db, req.params.id);
      const passwordHash = await hashPassword(password);

      db.transaction(() => {
        setPasswordHash(db, id, passwordHash);
        deleteAllSessions(db, id);
      });
      res.status(204).end();
    },
  );

  return router;
}
