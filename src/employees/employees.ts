import { and, asc, eq, ne } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "../db/database.ts";
import { employees } from "../db/schema.ts";
import { HttpError } from "../errors.ts";
import { parseInput } from "../validation.ts";
import { hashPassword } from "./password.ts";

/** The columns of an employee that may leave the server: no password hash. */
export const employeeColumns = {
  id: employees.id,
  username: employees.username,
  name: employees.name,
  role: employees.role,
  active: employees.active,
  createdAt: employees.createdAt,
};

export type Employee = Omit<typeof employees.$inferSelect, "passwordHash">;

const usernameSchema = z
  .string()
  .regex(
    /^[A-Za-z0-9._-]{3,32}$/,
    "Must be 3-32 characters: Latin letters, digits, '.', '_' or '-'",
  )
  .toLowerCase();

export const newPasswordSchema = z.string().min(8).max(128);

export const employeeDetails = z.object({
  username: usernameSchema,
  name: z.string().trim().min(1, "Must not be empty").max(100),
  role: z.enum(employees.role.enumValues),
  password: newPasswordSchema,
});

export type EmployeeDetails = z.output<typeof employeeDetails>;

/** Strict, so that an attempt to change the username is not silently ignored. */
export const employeeChanges = z
  .strictObject({
    name: employeeDetails.shape.name,
    role: employeeDetails.shape.role,
    active: z.boolean(),
  })
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, {
    message: "Must have at least one of: name, role, active",
  });

export type EmployeeChanges = z.output<typeof employeeChanges>;

const administratorDetails = employeeDetails.omit({ role: true });

export type AdministratorDetails = z.input<typeof administratorDetails>;

/** Includes deactivated employees. */
export function listEmployees(db: AppDatabase): Employee[] {
  return db
    .select(employeeColumns)
    .from(employees)
    .orderBy(asc(employees.id))
    .all();
}

export function findEmployeeById(
  db: AppDatabase,
  id: number,
): Employee | undefined {
  return db
    .select(employeeColumns)
    .from(employees)
    .where(eq(employees.id, id))
    .get();
}

/** Ignores letter case. The result includes the password hash. */
export function findEmployeeByUsername(db: AppDatabase, username: string) {
  return db
    .select()
    .from(employees)
    .where(eq(employees.username, username.toLowerCase()))
    .get();
}

/**
 * Expects details that `employeeDetails` has validated. Takes the hash, so that
 * the caller can check access after the slow hashing.
 */
export function createEmployee(
  db: AppDatabase,
  { username, name, role }: Omit<EmployeeDetails, "password">,
  passwordHash: string,
): Employee {
  const employee = db
    .insert(employees)
    .values({
      username,
      name,
      role,
      createdAt: new Date(),
      passwordHash,
    })
    .onConflictDoNothing({ target: employees.username })
    .returning(employeeColumns)
    .get() as Employee | undefined;
  if (!employee) {
    throw new HttpError(
      409,
      "USERNAME_TAKEN",
      `Username "${username}" is already taken`,
    );
  }

  return employee;
}

/**
 * Throws a `409` error and changes nothing if no active administrator would
 * remain. Expects changes that `employeeChanges` has validated. Call it in an
 * immediate transaction that also ends the sessions of a deactivated employee.
 */
export function updateEmployee(
  db: AppDatabase,
  employee: Employee,
  changes: EmployeeChanges,
): Employee {
  const updated = { ...employee, ...changes };
  const staysAdministrator = updated.active && updated.role === "admin";
  if (!staysAdministrator && !hasOtherAdministrator(db, employee.id)) {
    throw new HttpError(
      409,
      "LAST_ADMINISTRATOR",
      "The last active administrator must stay active and keep the role",
    );
  }

  db.update(employees).set(changes).where(eq(employees.id, employee.id)).run();
  return updated;
}

/** Whether an active administrator other than this employee exists. */
function hasOtherAdministrator(db: AppDatabase, employeeId: number) {
  const administrator = db
    .select({ id: employees.id })
    .from(employees)
    .where(
      and(
        eq(employees.role, "admin"),
        eq(employees.active, true),
        ne(employees.id, employeeId),
      ),
    )
    .get();
  return administrator !== undefined;
}

/** Works at any time, so that lost access can be recovered on the server. */
export async function createAdministrator(
  db: AppDatabase,
  details: AdministratorDetails,
): Promise<Employee> {
  const { username, name, password } = parseInput(
    administratorDetails,
    details,
  );
  const passwordHash = await hashPassword(password);
  return createEmployee(db, { username, name, role: "admin" }, passwordHash);
}

/** Sets the hash whatever the current one is. */
export function setPasswordHash(
  db: AppDatabase,
  employeeId: number,
  newHash: string,
) {
  db.update(employees)
    .set({ passwordHash: newHash })
    .where(eq(employees.id, employeeId))
    .run();
}

/** Returns `false` and changes nothing if `currentHash` is no longer current. */
export function replacePasswordHash(
  db: AppDatabase,
  employeeId: number,
  currentHash: string,
  newHash: string,
) {
  const { changes } = db
    .update(employees)
    .set({ passwordHash: newHash })
    .where(
      and(
        eq(employees.id, employeeId),
        eq(employees.passwordHash, currentHash),
      ),
    )
    .run();
  return changes > 0;
}
