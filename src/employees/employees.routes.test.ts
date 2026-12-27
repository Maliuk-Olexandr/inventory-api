import { eq } from "drizzle-orm";
import request from "supertest";
import { expect, test } from "vitest";
import { createApp } from "../app.ts";
import { employees } from "../db/schema.ts";
import { openTestDatabase } from "../testing/database.ts";
import { createAdministrator } from "./employees.ts";

const administrator = { username: "olena", password: "correct horse" };

const newEmployee = {
  username: "Ivan",
  name: "Ivan Bondar",
  role: "storekeeper",
  password: "battery staple",
};

type App = ReturnType<typeof createApp>;

async function signIn(app: App, username: string, password: string) {
  const response = await request(app)
    .post("/auth/login")
    .send({ username, password });
  expect(response.status).toBe(200);
  return response.body.token as string;
}

/** Creates an administrator and signs them in. */
async function setUp() {
  const db = openTestDatabase();
  await createAdministrator(db, { ...administrator, name: "Olena Koval" });
  const app = createApp(db);
  const token = await signIn(
    app,
    administrator.username,
    administrator.password,
  );
  return { db, app, token };
}

function addEmployee(app: App, token: string, body?: object) {
  return request(app)
    .post("/employees")
    .auth(token, { type: "bearer" })
    .send(body);
}

function get(app: App, token: string, path: string) {
  return request(app).get(path).auth(token, { type: "bearer" });
}

test.each(["storekeeper", "admin"])(
  "an administrator adds an employee with the role %s who signs in straight away",
  async (role) => {
    const { app, token } = await setUp();

    const response = await addEmployee(app, token, { ...newEmployee, role });

    expect(response.status).toBe(201);
    // Exact, so it also proves that there is no password hash.
    expect(response.body).toEqual({
      id: 2,
      username: "ivan",
      name: "Ivan Bondar",
      role,
      active: true,
      createdAt: expect.any(String),
    });

    const employeeToken = await signIn(app, "ivan", newEmployee.password);
    const me = await get(app, employeeToken, "/auth/me");
    expect(me.body).toEqual(response.body);
  },
);

test("a storekeeper gets 403 from every employee endpoint", async () => {
  const { app, token } = await setUp();
  await addEmployee(app, token, newEmployee);
  const storekeeper = await signIn(app, "ivan", newEmployee.password);

  const responses = [
    await addEmployee(app, storekeeper, { ...newEmployee, username: "petro" }),
    // The role is checked before the input.
    await addEmployee(app, storekeeper, {}),
    await get(app, storekeeper, "/employees"),
    await get(app, storekeeper, "/employees/2"),
    await get(app, storekeeper, "/employees/999"),
  ];

  for (const response of responses) {
    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      error: { code: "FORBIDDEN", message: "Administrator role required" },
    });
  }
});

test("the list has all employees, including deactivated ones", async () => {
  const { app, db, token } = await setUp();
  await addEmployee(app, token, newEmployee);
  // No endpoint deactivates employees yet.
  db.update(employees).set({ active: false }).where(eq(employees.id, 2)).run();

  const response = await get(app, token, "/employees");

  expect(response.status).toBe(200);
  // Exact, so it also proves that there are no password hashes.
  expect(response.body).toEqual([
    {
      id: 1,
      username: "olena",
      name: "Olena Koval",
      role: "admin",
      active: true,
      createdAt: expect.any(String),
    },
    {
      id: 2,
      username: "ivan",
      name: "Ivan Bondar",
      role: "storekeeper",
      active: false,
      createdAt: expect.any(String),
    },
  ]);
});

test("an administrator views one employee", async () => {
  const { app, token } = await setUp();
  const { body: employee } = await addEmployee(app, token, newEmployee);

  const response = await get(app, token, "/employees/2");

  expect(response.status).toBe(200);
  expect(response.body).toEqual(employee);
});

test.each(["3", "1.0", "ivan", "99999999999999999999"])(
  "viewing the employee %s, who does not exist, responds 404",
  async (id) => {
    const { app, token } = await setUp();

    const response = await get(app, token, `/employees/${id}`);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: "EMPLOYEE_NOT_FOUND", message: "Employee not found" },
    });
  },
);

test("a username taken in another letter case responds 409 and changes nothing", async () => {
  const { app, token } = await setUp();

  const response = await addEmployee(app, token, {
    ...newEmployee,
    username: "OLENA",
  });

  expect(response.status).toBe(409);
  expect(response.body).toEqual({
    error: {
      code: "USERNAME_TAKEN",
      message: 'Username "olena" is already taken',
    },
  });
  expect((await get(app, token, "/employees")).body).toHaveLength(1);
  await signIn(app, administrator.username, administrator.password);
});

test.each([
  ["a username with a space", { username: "ivan b" }, "username"],
  ["a blank name", { name: "  " }, "name"],
  ["an unknown role", { role: "manager" }, "role"],
  ["a missing role", { role: undefined }, "role"],
  ["a password of 7 characters", { password: "a".repeat(7) }, "password"],
])(
  "adding an employee with %s responds 400 and creates nobody",
  async (_case, invalid, field) => {
    const { app, token } = await setUp();

    const response = await addEmployee(app, token, {
      ...newEmployee,
      ...invalid,
    });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: {
        code: "BAD_REQUEST",
        message: expect.stringContaining(`${field}: `),
      },
    });
    expect((await get(app, token, "/employees")).body).toHaveLength(1);
  },
);

test("adding an employee without a body responds 400", async () => {
  const { app, token } = await setUp();

  const response = await addEmployee(app, token);

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("BAD_REQUEST");
});

test("viewing an employee with a malformed URL responds 400", async () => {
  const { app, token } = await setUp();

  const response = await get(app, token, "/employees/%zz");

  expect(response.status).toBe(400);
  expect(response.body).toEqual({
    error: { code: "BAD_REQUEST", message: "URL is malformed" },
  });
});
