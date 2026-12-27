import { expect, test } from "vitest";
import { createApp } from "../app.ts";
import { signIn } from "../testing/app.ts";
import { openTestDatabase } from "../testing/database.ts";
import { createAdministrator } from "./employees.ts";

const details = {
  username: "olena",
  name: "Olena Koval",
  password: "correct horse",
};

test("stores the username in lowercase", async () => {
  const administrator = await createAdministrator(openTestDatabase(), {
    ...details,
    username: "Olena.K_1-a",
  });

  expect(administrator).toMatchObject({
    username: "olena.k_1-a",
    role: "admin",
    active: true,
  });
});

test("creates another administrator when employees already exist", async () => {
  const db = openTestDatabase();
  await createAdministrator(db, details);

  await createAdministrator(db, { ...details, username: "ivan" });

  expect(
    (await signIn(createApp(db), { ...details, username: "ivan" })).status,
  ).toBe(200);
});

test("refuses a username taken in another letter case and changes nothing", async () => {
  const db = openTestDatabase();
  await createAdministrator(db, details);

  await expect(
    createAdministrator(db, {
      username: "OLENA",
      name: "Someone Else",
      password: "another password",
    }),
  ).rejects.toThrow('Username "olena" is already taken');

  expect((await signIn(createApp(db), details)).status).toBe(200);
  expect(
    (await signIn(createApp(db), { ...details, password: "another password" }))
      .status,
  ).toBe(401);
});

test.each([
  ["a username of 2 characters", { username: "ab" }, "username"],
  ["a username of 33 characters", { username: "a".repeat(33) }, "username"],
  ["a username with a space", { username: "olena k" }, "username"],
  ["a username with Cyrillic letters", { username: "олена" }, "username"],
  ["a username with a line break", { username: "olena\n" }, "username"],
  ["a blank name", { name: "  " }, "name"],
  ["a password of 7 characters", { password: "a".repeat(7) }, "password"],
  ["a password of 129 characters", { password: "a".repeat(129) }, "password"],
])("refuses %s and creates nobody", async (_case, invalid, field) => {
  const db = openTestDatabase();
  const input = { ...details, ...invalid };

  await expect(createAdministrator(db, input)).rejects.toThrow(`${field}: `);

  expect((await signIn(createApp(db), input)).status).toBe(401);
});

test.each([
  ["the shortest", { username: "abc", password: "a".repeat(8) }],
  ["the longest", { username: "a".repeat(32), password: "a".repeat(128) }],
])("accepts %s username and password", async (_case, valid) => {
  const db = openTestDatabase();

  await createAdministrator(db, { ...details, ...valid });

  expect((await signIn(createApp(db), valid)).status).toBe(200);
});
