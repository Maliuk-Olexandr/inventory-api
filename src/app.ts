import express from "express";
import type { AppDatabase } from "./db/database.ts";
import { errorHandler, notFoundHandler } from "./errors.ts";
import { healthRoutes } from "./health/health.routes.ts";

export function createApp(db: AppDatabase) {
  const app = express();

  app.use(healthRoutes(db));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
