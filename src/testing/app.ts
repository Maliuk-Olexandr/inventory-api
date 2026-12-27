import { once } from "node:events";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { createApp } from "../app.ts";
import { createAdministrator } from "../employees/employees.ts";
import { openTestDatabase } from "./database.ts";

export type App = ReturnType<typeof createApp>;

/** Of the administrator that `setUp` creates. */
export const credentials = { username: "olena", password: "correct horse" };

export const invalidCredentials = {
  error: {
    code: "INVALID_CREDENTIALS",
    message: "Invalid username or password",
  },
};

/** Creates an app with one administrator. */
export async function setUp() {
  const db = openTestDatabase();
  await createAdministrator(db, { ...credentials, name: "Olena Koval" });
  return { db, app: createApp(db) };
}

export function signIn(app: App, body: object = credentials) {
  return request(app).post("/auth/login").send(body);
}

/** Signs in, which must succeed, and returns the session token. */
export async function getToken(app: App, body: object = credentials) {
  const response = await signIn(app, body);
  if (response.status !== 200) {
    throw new Error(`Sign-in responded with ${response.status}`);
  }
  return response.body.token as string;
}

const storekeeperDetails = {
  username: "ivan",
  name: "Ivan Bondar",
  role: "storekeeper",
  password: "battery staple",
};

/** Creates an administrator and a storekeeper and signs them in. */
export async function setUpBothRoles() {
  const { app } = await setUp();
  const admin = await getToken(app);
  await request(app)
    .post("/employees")
    .auth(admin, { type: "bearer" })
    .send(storekeeperDetails)
    .expect(201);
  return { app, admin, storekeeper: await getToken(app, storekeeperDetails) };
}

/**
 * Sends the headers of a request, runs `whileOpen` once the server waits for
 * the body, then sends the body and returns the response status.
 */
export async function sendBodyAfter(
  app: App,
  token: string,
  { method, path, body }: { method: string; path: string; body: object },
  whileOpen: () => Promise<void>,
) {
  const server = app.listen(0);
  try {
    await once(server, "listening");
    const content = JSON.stringify(body);
    const open = httpRequest({
      port: (server.address() as AddressInfo).port,
      method,
      path,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(content),
        // The server answers `100 Continue` when it starts to handle the request.
        Expect: "100-continue",
      },
    });
    const responded = once(open, "response");
    await once(open, "continue");
    await whileOpen();
    open.end(content);
    const [response] = await responded;
    response.resume();
    return response.statusCode as number;
  } finally {
    server.close();
  }
}
