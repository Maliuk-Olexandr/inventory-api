import { sql } from "drizzle-orm";
import request from "supertest";
import { afterEach, expect, test, vi } from "vitest";
import { employees } from "../db/schema.ts";
import { createAdministrator } from "../employees/employees.ts";
import {
  type App,
  credentials,
  getToken,
  invalidCredentials,
  sendBodyAfter,
  setUp,
  signIn,
} from "../testing/app.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function getMe(app: App, token: string) {
  return request(app).get("/auth/me").auth(token, { type: "bearer" });
}

test("an administrator signs in and sees their own details", async () => {
  const { app } = await setUp();

  const response = await getMe(app, await getToken(app));

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    id: 1,
    username: "olena",
    name: "Olena Koval",
    role: "admin",
    active: true,
    createdAt: expect.any(String),
  });
});

const unauthorized = {
  error: { code: "UNAUTHORIZED", message: "Authentication required" },
};

test("sign-in ignores the letter case of the username", async () => {
  const { app } = await setUp();

  const response = await signIn(app, { ...credentials, username: "OLena" });

  expect(response.status).toBe(200);
});

test("an unknown username and a wrong password get the same 401", async () => {
  const { app } = await setUp();

  const unknown = await signIn(app, { ...credentials, username: "ivan" });
  const wrong = await signIn(app, { ...credentials, password: "wrong" });

  expect(unknown.status).toBe(401);
  expect(unknown.body).toEqual(invalidCredentials);
  expect(wrong.status).toBe(401);
  expect(wrong.body).toEqual(invalidCredentials);
});

test("a deactivated employee gets the same 401 and loses access", async () => {
  const { app, db } = await setUp();
  const token = await getToken(app);
  // Directly, because the API refuses to deactivate the last administrator.
  db.update(employees).set({ active: false }).run();

  const response = await signIn(app);

  expect(response.status).toBe(401);
  expect(response.body).toEqual(invalidCredentials);
  expect((await getMe(app, token)).status).toBe(401);
});

test.each([
  ["get", "/auth/me"],
  ["get", "/auth/login"],
  ["post", "/auth/logout"],
  ["put", "/auth/password"],
  ["post", "/health"],
  ["get", "/unknown"],
] as const)("%s %s without a session responds 401", async (method, path) => {
  const { app } = await setUp();

  const response = await request(app)[method](path);

  expect(response.status).toBe(401);
  expect(response.body).toEqual(unauthorized);
});

test.each([
  "Bearer unknown-token",
  "Bearer",
  "Basic b2xlbmE6Y29ycmVjdCBob3JzZQ==",
])("the header Authorization: %s responds 401", async (header) => {
  const { app } = await setUp();

  const response = await request(app)
    .get("/auth/me")
    .set("Authorization", header);

  expect(response.status).toBe(401);
  expect(response.body).toEqual(unauthorized);
});

test("malformed JSON without a session responds 401 outside sign-in", async () => {
  const { app } = await setUp();

  const response = await request(app)
    .post("/unknown")
    .type("json")
    .send("{oops");

  expect(response.status).toBe(401);
});

test.each([
  ["a missing password", { username: "olena" }],
  ["an empty username", { ...credentials, username: "" }],
  ["a password that is not a string", { ...credentials, password: 12345678 }],
])("sign-in with %s responds 400", async (_case, body) => {
  const { app } = await setUp();

  const response = await signIn(app, body);

  expect(response.status).toBe(400);
  expect(response.body).toEqual({
    error: { code: "BAD_REQUEST", message: expect.any(String) },
  });
});

test("sign-in without a body responds 400", async () => {
  const { app } = await setUp();

  const response = await request(app).post("/auth/login");

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("BAD_REQUEST");
});

test("malformed JSON responds 400", async () => {
  const { app } = await setUp();

  const response = await request(app)
    .post("/auth/login")
    .type("json")
    .send('{"username": ');

  expect(response.status).toBe(400);
  expect(response.body).toEqual({
    error: { code: "BAD_REQUEST", message: "Request body is not valid JSON" },
  });
});

test("a request body with corrupt compression responds 400", async () => {
  const { app } = await setUp();

  const response = await request(app)
    .post("/auth/login")
    .type("json")
    .set("Content-Encoding", "gzip")
    .send("not gzip");

  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe("BAD_REQUEST");
});

test("a request body that is too large responds 413", async () => {
  const { app } = await setUp();

  const response = await signIn(app, {
    ...credentials,
    password: "x".repeat(200_000),
  });

  expect(response.status).toBe(413);
  expect(response.body.error.code).toBe("PAYLOAD_TOO_LARGE");
});

test("an unknown path with a session responds 404", async () => {
  const { app } = await setUp();
  const token = await getToken(app);

  const response = await request(app)
    .get("/unknown")
    .auth(token, { type: "bearer" });

  expect(response.status).toBe(404);
  expect(response.body).toEqual({
    error: { code: "NOT_FOUND", message: "Resource not found" },
  });
});

test("an employee can hold several sessions at once", async () => {
  const { app } = await setUp();

  const first = await getToken(app);
  const second = await getToken(app);

  expect(first).not.toBe(second);
  expect((await getMe(app, first)).status).toBe(200);
  expect((await getMe(app, second)).status).toBe(200);
});

test("a session ends 12 hours after sign-in, even when it is used", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-01-01T08:00:00Z") });
  const { app } = await setUp();
  const token = await getToken(app);

  vi.setSystemTime(new Date("2026-01-01T19:59:59Z"));
  expect((await getMe(app, token)).status).toBe(200);

  vi.setSystemTime(new Date("2026-01-01T20:00:00Z"));
  expect((await getMe(app, token)).status).toBe(401);
});

test("a successful sign-in deletes expired sessions only", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-01-01T08:00:00Z") });
  const { app } = await setUp();
  const expired = await getToken(app);
  vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
  const valid = await getToken(app);

  vi.setSystemTime(new Date("2026-01-01T21:00:00Z"));
  await getToken(app);

  // Back to a time when both sessions would be valid if they still existed.
  vi.setSystemTime(new Date("2026-01-01T13:00:00Z"));
  expect((await getMe(app, expired)).status).toBe(401);
  expect((await getMe(app, valid)).status).toBe(200);
});

function signOut(app: App, token: string) {
  return request(app).post("/auth/logout").auth(token, { type: "bearer" });
}

test("sign-out ends the current session only", async () => {
  const { app } = await setUp();
  const current = await getToken(app);
  const other = await getToken(app);

  const response = await signOut(app, current);

  expect(response.status).toBe(204);
  expect((await getMe(app, current)).status).toBe(401);
  expect((await getMe(app, other)).status).toBe(200);
});

const newPassword = "battery staple";

function changePassword(app: App, token: string, body: object) {
  return request(app)
    .put("/auth/password")
    .auth(token, { type: "bearer" })
    .send(body);
}

test("a password change replaces the password and ends the other sessions", async () => {
  const { app, db } = await setUp();
  await createAdministrator(db, {
    ...credentials,
    username: "ivan",
    name: "Ivan Bondar",
  });
  const current = await getToken(app);
  const other = await getToken(app);
  const colleague = (await signIn(app, { ...credentials, username: "ivan" }))
    .body.token;

  const response = await changePassword(app, current, {
    currentPassword: credentials.password,
    newPassword,
  });

  expect(response.status).toBe(204);
  expect((await getMe(app, current)).status).toBe(200);
  expect((await getMe(app, other)).status).toBe(401);
  expect((await getMe(app, colleague)).status).toBe(200);
  expect((await signIn(app)).status).toBe(401);
  expect(
    (await signIn(app, { ...credentials, password: newPassword })).status,
  ).toBe(200);
});

test("a wrong current password is refused and changes nothing", async () => {
  const { app } = await setUp();
  const current = await getToken(app);
  const other = await getToken(app);

  const response = await changePassword(app, current, {
    currentPassword: "wrong",
    newPassword,
  });

  expect(response.status).toBe(403);
  expect(response.body).toEqual({
    error: { code: "WRONG_PASSWORD", message: "Current password is wrong" },
  });
  expect((await getMe(app, current)).status).toBe(200);
  expect((await getMe(app, other)).status).toBe(200);
  expect((await signIn(app)).status).toBe(200);
});

test.each([
  ["a missing current password", { newPassword }],
  ["a missing new password", { currentPassword: credentials.password }],
  [
    "a new password of 7 characters",
    { currentPassword: credentials.password, newPassword: "a".repeat(7) },
  ],
  [
    "a new password of 129 characters",
    { currentPassword: credentials.password, newPassword: "a".repeat(129) },
  ],
])(
  "a password change with %s responds 400 and changes nothing",
  async (_case, body) => {
    const { app } = await setUp();
    const token = await getToken(app);

    const response = await changePassword(app, token, body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("BAD_REQUEST");
    expect((await signIn(app)).status).toBe(200);
  },
);

test.each([8, 128])(
  "accepts a new password of %i characters",
  async (length) => {
    const { app } = await setUp();
    const password = "a".repeat(length);

    const response = await changePassword(app, await getToken(app), {
      currentPassword: credentials.password,
      newPassword: password,
    });

    expect(response.status).toBe(204);
    expect((await signIn(app, { ...credentials, password })).status).toBe(200);
  },
);

test.each(["signs out", "is deactivated"])(
  "a password change of an employee who %s before the body arrives responds 401 and changes nothing",
  async (event) => {
    const { app, db } = await setUp();
    const ivan = { ...credentials, username: "ivan" };
    await createAdministrator(db, { ...ivan, name: "Ivan Bondar" });
    const olenaToken = await getToken(app);
    const ivanToken = await getToken(app, ivan);
    const setActive = async (active: boolean) => {
      const response = await request(app)
        .patch("/employees/2")
        .auth(olenaToken, { type: "bearer" })
        .send({ active });
      expect(response.status).toBe(200);
    };

    const status = await sendBodyAfter(
      app,
      ivanToken,
      {
        method: "PUT",
        path: "/auth/password",
        body: { currentPassword: ivan.password, newPassword },
      },
      async () => {
        if (event === "signs out") {
          expect((await signOut(app, ivanToken)).status).toBe(204);
        } else {
          await setActive(false);
        }
      },
    );

    expect(status).toBe(401);
    await setActive(true);
    expect((await signIn(app, ivan)).status).toBe(200);
  },
);

test("only one of two simultaneous password changes succeeds", async () => {
  const { app } = await setUp();
  const tokens = [await getToken(app), await getToken(app)];

  const responses = await Promise.all(
    tokens.map((token) =>
      changePassword(app, token, {
        currentPassword: credentials.password,
        newPassword,
      }),
    ),
  );

  const statuses = responses.map(({ status }) => status);
  expect(statuses.filter((status) => status === 204)).toHaveLength(1);
  // 401 if the first change ended the session before the second one started.
  expect(statuses.some((status) => status === 401 || status === 403)).toBe(
    true,
  );
});

test("a sign-in with the old password during a password change gives no lasting access", async () => {
  const { app } = await setUp();
  const token = await getToken(app);

  let changed = false;
  const change = changePassword(app, token, {
    currentPassword: credentials.password,
    newPassword,
  }).then((response) => {
    changed = true;
    return response;
  });
  // Spread over the whole change, so that some sign-ins check the password
  // before it is replaced and finish after.
  const signIns = [];
  while (!changed) {
    // `then` sends the request now; supertest otherwise waits for `await`.
    signIns.push(signIn(app).then((response) => response));
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  expect((await change).status).toBe(204);
  for (const { status, body } of await Promise.all(signIns)) {
    // 429 if too many sign-ins were being checked at once.
    expect([200, 401, 429]).toContain(status);
    if (status === 200) {
      expect((await getMe(app, body.token)).status).toBe(401);
    }
  }
});

test("a storekeeper changes their password and signs out", async () => {
  const { app, db } = await setUp();
  db.update(employees).set({ role: "storekeeper" }).run();
  const token = await getToken(app);

  const change = await changePassword(app, token, {
    currentPassword: credentials.password,
    newPassword,
  });

  expect(change.status).toBe(204);
  expect((await signOut(app, token)).status).toBe(204);
});

const tooManyAttempts = {
  error: {
    code: "TOO_MANY_ATTEMPTS",
    message: "Too many failed attempts, try again later",
  },
};

const guess = { currentPassword: "wrong", newPassword };
const validChange = { currentPassword: credentials.password, newPassword };

async function guessPassword(app: App, token: string, times: number) {
  for (let i = 0; i < times; i++) {
    expect((await changePassword(app, token, guess)).status).toBe(403);
  }
}

test("after 5 wrong current passwords a change responds 429 until 15 minutes pass", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-01-01T08:00:00Z") });
  const { app } = await setUp();
  const token = await getToken(app);
  const otherToken = await getToken(app);
  await guessPassword(app, token, 5);

  vi.setSystemTime(new Date("2026-01-01T08:14:59Z"));
  const limited = await changePassword(app, otherToken, validChange);

  expect(limited.status).toBe(429);
  expect(limited.body).toEqual(tooManyAttempts);
  expect((await signIn(app)).status).toBe(200);

  vi.setSystemTime(new Date("2026-01-01T08:15:00Z"));
  expect((await changePassword(app, token, validChange)).status).toBe(204);
});

test("a successful password change resets the failed attempts", async () => {
  const { app } = await setUp();
  const token = await getToken(app);
  await guessPassword(app, token, 4);

  expect((await changePassword(app, token, validChange)).status).toBe(204);

  await guessPassword(app, token, 5);
});

test("wrong current passwords do not limit another employee", async () => {
  const { app, db } = await setUp();
  const ivan = { ...credentials, username: "ivan" };
  await createAdministrator(db, { ...ivan, name: "Ivan Bondar" });
  await guessPassword(app, await getToken(app), 5);

  const ivanToken = (await signIn(app, ivan)).body.token;

  expect((await changePassword(app, ivanToken, validChange)).status).toBe(204);
});

test("simultaneous wrong current passwords do not bypass the limit", async () => {
  const { app } = await setUp();
  const token = await getToken(app);

  const responses = await Promise.all(
    Array.from({ length: 8 }, () => changePassword(app, token, guess)),
  );

  const statuses = responses.map(({ status }) => status).sort();
  expect(statuses).toEqual([403, 403, 403, 403, 403, 429, 429, 429]);
});

async function failSignIn(app: App, username: string, times: number) {
  for (let i = 0; i < times; i++) {
    const response = await signIn(app, { username, password: "wrong" });
    expect(response.status).toBe(401);
  }
}

test.each([
  ["an existing", credentials.username, 200],
  ["an unknown", "nobody", 401],
])(
  "after 5 failed sign-ins %s username responds 429 until 15 minutes after the first",
  async (_case, username, statusAfterwards) => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-01-01T08:00:00Z"),
    });
    const { app } = await setUp();
    await failSignIn(app, username, 1);
    vi.setSystemTime(new Date("2026-01-01T08:10:00Z"));
    await failSignIn(app, username, 4);

    vi.setSystemTime(new Date("2026-01-01T08:14:59Z"));
    const limited = await signIn(app, { ...credentials, username });

    expect(limited.status).toBe(429);
    expect(limited.body).toEqual(tooManyAttempts);

    vi.setSystemTime(new Date("2026-01-01T08:15:00Z"));
    const afterwards = await signIn(app, { ...credentials, username });

    expect(afterwards.status).toBe(statusAfterwards);
  },
);

test("failed sign-ins count together whatever the letter case of the username", async () => {
  const { app } = await setUp();
  await failSignIn(app, "olena", 3);
  await failSignIn(app, "OLena", 2);

  expect((await signIn(app)).status).toBe(429);
  expect(
    (await signIn(app, { ...credentials, username: "OLENA" })).status,
  ).toBe(429);
});

test("a successful sign-in resets the failed sign-ins", async () => {
  const { app } = await setUp();
  await failSignIn(app, "olena", 4);

  expect((await signIn(app)).status).toBe(200);

  await failSignIn(app, "olena", 5);
});

test("failed sign-ins do not limit another username", async () => {
  const { app } = await setUp();
  await failSignIn(app, "ivan", 5);

  expect((await signIn(app)).status).toBe(200);
});

test("simultaneous failed sign-ins do not bypass the limit", async () => {
  const { app } = await setUp();

  const responses = await Promise.all(
    Array.from({ length: 8 }, () =>
      signIn(app, { ...credentials, password: "wrong" }),
    ),
  );

  const statuses = responses.map(({ status }) => status).sort();
  expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429, 429]);
});

test.each(["employees", "sessions"])(
  "a sign-in that fails without the %s table does not change the failed sign-ins",
  async (table) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { app, db } = await setUp();
    await failSignIn(app, "olena", 4);

    db.run(sql`ALTER TABLE ${sql.identifier(table)} RENAME TO unavailable`);
    for (let i = 0; i < 3; i++) {
      expect((await signIn(app)).status).toBe(500);
    }
    db.run(sql`ALTER TABLE unavailable RENAME TO ${sql.identifier(table)}`);

    await failSignIn(app, "olena", 1);
    expect((await signIn(app)).status).toBe(429);
  },
);

test("a password change that fails with a server error does not change the failed attempts", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { app, db } = await setUp();
  const token = await getToken(app);
  await guessPassword(app, token, 4);

  // The session check does not read this column, the password check does.
  db.run(sql`ALTER TABLE employees RENAME COLUMN password_hash TO unavailable`);
  for (let i = 0; i < 3; i++) {
    expect((await changePassword(app, token, validChange)).status).toBe(500);
  }
  db.run(sql`ALTER TABLE employees RENAME COLUMN unavailable TO password_hash`);

  await guessPassword(app, token, 1);
  expect((await changePassword(app, token, validChange)).status).toBe(429);
});
