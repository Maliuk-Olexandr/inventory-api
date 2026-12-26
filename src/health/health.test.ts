import request from "supertest";
import { expect, test } from "vitest";
import { createApp } from "../app.ts";
import { openDatabase } from "../db/database.ts";

test("GET /health responds 200 when the database is available", async () => {
  const db = openDatabase(":memory:");

  const response = await request(createApp(db)).get("/health");

  expect(response.status).toBe(200);
  expect(response.body).toEqual({ status: "ok" });
});

test("GET /health responds 503 when the database is unavailable", async () => {
  const db = openDatabase(":memory:");
  db.$client.close();

  const response = await request(createApp(db)).get("/health");

  expect(response.status).toBe(503);
  expect(response.body).toEqual({ status: "error" });
});
