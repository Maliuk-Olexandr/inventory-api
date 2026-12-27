import { and, eq } from "drizzle-orm";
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

const administratorDetails = z.object({
  username: usernameSchema,
  name: z.string().trim().min(1, "Must not be empty").max(100),
  password: newPasswordSchema,
});

export type AdministratorDetails = z.input<typeof administratorDetails>;

/** Ignores letter case. The result includes the password hash. */
export function findEmployeeByUsername(db: AppDatabase, username: string) {
  return db
    .select()
    .from(employees)
    .where(eq(employees.username, username.toLowerCase()))
    .get();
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

  const administrator = db
    .insert(employees)
    .values({
      username,
      name,
      role: "admin",
      createdAt: new Date(),
      passwordHash,
    })
    .onConflictDoNothing({ target: employees.username })
    .returning(employeeColumns)
    .get() as Employee | undefined;
  if (!administrator) {
    throw new HttpError(
      409,
      "USERNAME_TAKEN",
      `Username "${username}" is already taken`,
    );
  }

  return administrator;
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
