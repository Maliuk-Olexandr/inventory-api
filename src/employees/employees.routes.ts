import express, { type Request, Router } from "express";
import { requireAdministrator } from "../auth/auth.routes.ts";
import type { AppDatabase } from "../db/database.ts";
import { HttpError } from "../errors.ts";
import { parseInput } from "../validation.ts";
import {
  createEmployee,
  employeeDetails,
  findEmployeeById,
  listEmployees,
} from "./employees.ts";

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
      const { id } = req.params;
      // Text that is not an id, such as `1.0`, belongs to no employee.
      const employee = /^[1-9]\d*$/.test(id)
        ? findEmployeeById(db, Number(id))
        : undefined;
      if (!employee) {
        throw new HttpError(404, "EMPLOYEE_NOT_FOUND", "Employee not found");
      }
      res.json(employee);
    },
  );

  return router;
}
