import request from "supertest";
import { afterEach, expect, test, vi } from "vitest";
import { createApp } from "../app.ts";
import { employees } from "../db/schema.ts";
import { createAdministrator } from "../employees/employees.ts";
import { openTestDatabase } from "../testing/database.ts";

const credentials = { username: "olena", password: "correct horse" };

afterEach(() => {
  vi.useRealTimers();
});

async function setUp() {
  const db = openTestDatabase();
  await createAdministrator(db, { ...credentials, name: "Olena Koval" });
  return { db, app: createApp(db) };
}

type App = ReturnType<typeof createApp>;

function signIn(app: App, body: object = credentials) {
  return request(app).post("/auth/login").send(body);
}

async function getToken(app: App) {
  const response = await signIn(app);
  expect(response.status).toBe(200);
  return response.body.token as string;
}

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

const invalidCredentials = {
  error: {
    code: "INVALID_CREDENTIALS",
    message: "Invalid username or password",
  },
};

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
  // No endpoint deactivates employees yet.
  db.update(employees).set({ active: false }).run();

  const response = await signIn(app);

  expect(response.status).toBe(401);
  expect(response.body).toEqual(invalidCredentials);
  expect((await getMe(app, token)).status).toBe(401);
});

test.each([
  ["get", "/auth/me"],
  ["get", "/auth/login"],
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
