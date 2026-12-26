import express from "express";
import request from "supertest";
import { expect, test } from "vitest";
import { createApp } from "./app.ts";
import { openDatabase } from "./db/database.ts";
import { errorHandler } from "./errors.ts";

test("an unknown path responds 404 with a JSON error", async () => {
  const response = await request(createApp(openDatabase(":memory:"))).get(
    "/unknown",
  );

  expect(response.status).toBe(404);
  expect(response.body).toEqual({
    error: { code: "NOT_FOUND", message: "Resource not found" },
  });
});

test("an unexpected error responds 500 without internal details", async () => {
  const app = express();
  app.get("/boom", () => {
    throw new Error("secret detail");
  });
  app.use(errorHandler);

  const response = await request(app).get("/boom");

  expect(response.status).toBe(500);
  expect(response.body).toEqual({
    error: { code: "INTERNAL_ERROR", message: "Internal server error" },
  });
});
