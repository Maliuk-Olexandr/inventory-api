import request from "supertest";
import { expect, test } from "vitest";
import {
  type App,
  getToken,
  invalidCredentials,
  sendBodyAfter,
  setUp as setUpApp,
  signIn,
} from "../testing/app.ts";

const newEmployee = {
  username: "Ivan",
  name: "Ivan Bondar",
  role: "storekeeper",
  password: "battery staple",
};

const ivanCredentials = { username: "ivan", password: newEmployee.password };

/** Creates an administrator and signs them in. */
async function setUp() {
  const { app } = await setUpApp();
  return { app, token: await getToken(app) };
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

function updateEmployee(
  app: App,
  token: string,
  id: number | string,
  body?: object,
) {
  return request(app)
    .patch(`/employees/${id}`)
    .auth(token, { type: "bearer" })
    .send(body);
}

function resetPassword(
  app: App,
  token: string,
  id: number | string,
  body?: object,
) {
  return request(app)
    .put(`/employees/${id}/password`)
    .auth(token, { type: "bearer" })
    .send(body);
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

    const employeeToken = await getToken(app, ivanCredentials);
    const me = await get(app, employeeToken, "/auth/me");
    expect(me.body).toEqual(response.body);
  },
);

test("a storekeeper gets 403 from every employee endpoint", async () => {
  const { app, token } = await setUp();
  await addEmployee(app, token, newEmployee);
  const storekeeper = await getToken(app, ivanCredentials);

  const responses = [
    await addEmployee(app, storekeeper, { ...newEmployee, username: "petro" }),
    // The role is checked before the input.
    await addEmployee(app, storekeeper, {}),
    await get(app, storekeeper, "/employees"),
    await get(app, storekeeper, "/employees/2"),
    await get(app, storekeeper, "/employees/999"),
    await updateEmployee(app, storekeeper, 2, { role: "admin" }),
    await updateEmployee(app, storekeeper, 999, {}),
    await resetPassword(app, storekeeper, 1, { password: "new password" }),
    await resetPassword(app, storekeeper, 999, {}),
  ];

  for (const response of responses) {
    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      error: { code: "FORBIDDEN", message: "Administrator role required" },
    });
  }
});

test("the list has all employees, including deactivated ones", async () => {
  const { app, token } = await setUp();
  await addEmployee(app, token, newEmployee);
  await updateEmployee(app, token, 2, { active: false });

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
  "the employee %s, who does not exist, responds 404",
  async (id) => {
    const { app, token } = await setUp();

    const responses = [
      await get(app, token, `/employees/${id}`),
      await updateEmployee(app, token, id, { name: "Ivan Melnyk" }),
      await resetPassword(app, token, id, { password: "new password" }),
    ];

    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: { code: "EMPLOYEE_NOT_FOUND", message: "Employee not found" },
      });
    }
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
  await getToken(app);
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

test("an administrator changes the name and the role of an employee", async () => {
  const { app, token } = await setUp();
  const { body: employee } = await addEmployee(app, token, newEmployee);

  const response = await updateEmployee(app, token, 2, {
    name: " Ivan Melnyk ",
    role: "admin",
  });

  expect(response.status).toBe(200);
  // Exact, so it also proves that there is no password hash.
  expect(response.body).toEqual({
    ...employee,
    name: "Ivan Melnyk",
    role: "admin",
  });
  expect((await get(app, token, "/employees/2")).body).toEqual(response.body);
});

test("a role change applies to the existing sessions of the employee", async () => {
  const { app, token } = await setUp();
  await addEmployee(app, token, newEmployee);
  const ivan = await getToken(app, ivanCredentials);
  expect((await get(app, ivan, "/employees")).status).toBe(403);

  await updateEmployee(app, token, 2, { role: "admin" });
  expect((await get(app, ivan, "/employees")).status).toBe(200);

  await updateEmployee(app, token, 2, { role: "storekeeper" });
  expect((await get(app, ivan, "/employees")).status).toBe(403);
  expect((await get(app, ivan, "/auth/me")).status).toBe(200);
});

test.each([
  ["a username", { name: "Ivan Melnyk", username: "petro" }, "username"],
  ["a blank name", { name: "  " }, "name: "],
  ["an unknown role", { role: "manager" }, "role: "],
  ["an active state that is not a boolean", { active: "false" }, "active: "],
  ["no changes", {}, "at least one"],
  ["no body", undefined, "expected object"],
])(
  "updating an employee with %s responds 400 and changes nothing",
  async (_case, body, message) => {
    const { app, token } = await setUp();
    const { body: employee } = await addEmployee(app, token, newEmployee);

    const response = await updateEmployee(app, token, 2, body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: "BAD_REQUEST", message: expect.stringContaining(message) },
    });
    expect((await get(app, token, "/employees/2")).body).toEqual(employee);
  },
);

test("a deactivated employee loses access and gets the same 401 as for a wrong password", async () => {
  const { app, token } = await setUp();
  await addEmployee(app, token, newEmployee);
  const sessions = [
    await getToken(app, ivanCredentials),
    await getToken(app, ivanCredentials),
  ];

  const response = await updateEmployee(app, token, 2, { active: false });

  expect(response.status).toBe(200);
  expect(response.body.active).toBe(false);
  for (const session of sessions) {
    expect((await get(app, session, "/auth/me")).status).toBe(401);
  }
  const correct = await signIn(app, ivanCredentials);
  const wrong = await signIn(app, { username: "ivan", password: "wrong" });
  for (const { status, body } of [correct, wrong]) {
    expect(status).toBe(401);
    expect(body).toEqual(invalidCredentials);
  }
  expect((await get(app, token, "/auth/me")).status).toBe(200);
});

test("an employee who is activated again signs in, but their old sessions stay ended", async () => {
  const { app, token } = await setUp();
  await addEmployee(app, token, newEmployee);
  const oldSession = await getToken(app, ivanCredentials);
  await updateEmployee(app, token, 2, { active: false });

  const response = await updateEmployee(app, token, 2, { active: true });

  expect(response.status).toBe(200);
  expect(response.body.active).toBe(true);
  expect((await get(app, oldSession, "/auth/me")).status).toBe(401);
  const newSession = await getToken(app, ivanCredentials);
  expect((await get(app, newSession, "/auth/me")).status).toBe(200);
});

test.each(["after", "before"])(
  "a sign-in in progress during a deactivation leaves no working session when activation comes %s it finishes",
  async (activation) => {
    const { app, token } = await setUp();
    await addEmployee(app, token, newEmployee);

    // `then` sends the requests now; supertest otherwise waits for `await`.
    const signIns = Array.from({ length: 4 }, () =>
      signIn(app, ivanCredentials).then((response) => response),
    );
    // Lets the password checks start; they take much longer than this.
    await new Promise((resolve) => setTimeout(resolve, 20));
    await updateEmployee(app, token, 2, { active: false });
    if (activation === "after") {
      await Promise.all(signIns);
    }
    await updateEmployee(app, token, 2, { active: true });

    for (const { status, body } of await Promise.all(signIns)) {
      expect([200, 401]).toContain(status);
      if (status === 200) {
        expect((await get(app, body.token, "/auth/me")).status).toBe(401);
      }
    }
  },
);

test.each([
  ["deactivating", { active: false }],
  ["demoting", { role: "storekeeper" }],
])(
  "%s the last active administrator responds 409 and changes nothing",
  async (_case, change) => {
    const { app, token } = await setUp();
    // Neither a storekeeper nor a deactivated administrator counts.
    await addEmployee(app, token, newEmployee);
    await addEmployee(app, token, {
      ...newEmployee,
      username: "petro",
      role: "admin",
    });
    await updateEmployee(app, token, 3, { active: false });
    const before = await get(app, token, "/employees");

    const response = await updateEmployee(app, token, 1, {
      name: "Someone Else",
      ...change,
    });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: {
        code: "LAST_ADMINISTRATOR",
        message:
          "The last active administrator must stay active and keep the role",
      },
    });
    // The session of the administrator still works too.
    const after = await get(app, token, "/employees");
    expect(after.status).toBe(200);
    expect(after.body).toEqual(before.body);
  },
);

test.each([
  ["deactivated", { active: false }, 401],
  ["demoted", { role: "storekeeper" }, 403],
])(
  "an administrator is %s when another active one exists",
  async (_case, change, statusAfterwards) => {
    const { app, token } = await setUp();
    await addEmployee(app, token, { ...newEmployee, role: "admin" });

    const response = await updateEmployee(app, token, 1, change);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject(change);
    expect((await get(app, token, "/employees")).status).toBe(statusAfterwards);
  },
);

test("the last active administrator can change their name", async () => {
  const { app, token } = await setUp();

  const response = await updateEmployee(app, token, 1, {
    name: "Olena Melnyk",
    role: "admin",
    active: true,
  });

  expect(response.status).toBe(200);
  expect(response.body.name).toBe("Olena Melnyk");
});

test("a password reset replaces the password and ends all sessions of the employee", async () => {
  const { app, token } = await setUp();
  await addEmployee(app, token, newEmployee);
  const sessions = [
    await getToken(app, ivanCredentials),
    await getToken(app, ivanCredentials),
  ];

  const response = await resetPassword(app, token, 2, {
    password: "new password",
  });

  expect(response.status).toBe(204);
  for (const session of sessions) {
    expect((await get(app, session, "/auth/me")).status).toBe(401);
  }
  const old = await signIn(app, ivanCredentials);
  expect(old.status).toBe(401);
  const newSession = await getToken(app, {
    username: "ivan",
    password: "new password",
  });
  expect((await get(app, newSession, "/auth/me")).status).toBe(200);
  expect((await get(app, token, "/auth/me")).status).toBe(200);
});

test("a password reset does not activate a deactivated employee", async () => {
  const { app, token } = await setUp();
  await addEmployee(app, token, newEmployee);
  await updateEmployee(app, token, 2, { active: false });

  const response = await resetPassword(app, token, 2, {
    password: "new password",
  });

  expect(response.status).toBe(204);
  expect(
    (await signIn(app, { username: "ivan", password: "new password" })).status,
  ).toBe(401);
  await updateEmployee(app, token, 2, { active: true });
  await getToken(app, { username: "ivan", password: "new password" });
});

test.each([8, 128])(
  "a password reset accepts a password of %i characters",
  async (length) => {
    const { app, token } = await setUp();
    await addEmployee(app, token, newEmployee);
    const password = "a".repeat(length);

    const response = await resetPassword(app, token, 2, { password });

    expect(response.status).toBe(204);
    await getToken(app, { username: "ivan", password });
  },
);

test.each([
  ["a password of 7 characters", { password: "a".repeat(7) }],
  ["a password of 129 characters", { password: "a".repeat(129) }],
  ["a missing password", {}],
  ["no body", undefined],
])(
  "a password reset with %s responds 400 and changes nothing",
  async (_case, body) => {
    const { app, token } = await setUp();
    await addEmployee(app, token, newEmployee);
    const session = await getToken(app, ivanCredentials);

    const response = await resetPassword(app, token, 2, body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("BAD_REQUEST");
    expect((await get(app, session, "/auth/me")).status).toBe(200);
    await getToken(app, ivanCredentials);
  },
);

test("an employee cannot be deleted", async () => {
  const { app, token } = await setUp();
  await addEmployee(app, token, newEmployee);

  const response = await request(app)
    .delete("/employees/2")
    .auth(token, { type: "bearer" });

  expect(response.status).toBe(404);
  expect((await get(app, token, "/employees/2")).status).toBe(200);
});

const openRequests = [
  {
    method: "POST",
    path: "/employees",
    body: { ...newEmployee, username: "taras", role: "admin" },
  },
  { method: "PATCH", path: "/employees/3", body: { role: "admin" } },
  {
    method: "PUT",
    path: "/employees/3/password",
    body: { password: "new password" },
  },
];

test.each(
  openRequests.flatMap((openRequest) => [
    { ...openRequest, change: { active: false }, status: 401 },
    { ...openRequest, change: { role: "storekeeper" }, status: 403 },
  ]),
)(
  "$method $path of an administrator who gets $change before the body arrives responds $status and changes nothing",
  async ({ change, status, ...openRequest }) => {
    const { app, token } = await setUp();
    await addEmployee(app, token, { ...newEmployee, role: "admin" });
    await addEmployee(app, token, { ...newEmployee, username: "petro" });
    const ivanToken = await getToken(app, ivanCredentials);
    let before: unknown;

    const actualStatus = await sendBodyAfter(
      app,
      ivanToken,
      openRequest,
      async () => {
        const response = await updateEmployee(app, token, 2, change);
        expect(response.status).toBe(200);
        before = (await get(app, token, "/employees")).body;
      },
    );

    expect(actualStatus).toBe(status);
    expect((await get(app, token, "/employees")).body).toEqual(before);
    // Fails if the password was reset.
    await getToken(app, { username: "petro", password: newEmployee.password });
  },
);
