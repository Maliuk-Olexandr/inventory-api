import express from "express";
import { authRoutes, loginRoutes, requireSession } from "./auth/auth.routes.ts";
import type { AppDatabase } from "./db/database.ts";
import { employeeRoutes } from "./employees/employees.routes.ts";
import { errorHandler, notFoundHandler } from "./errors.ts";
import { healthRoutes } from "./health/health.routes.ts";
import { movementRoutes } from "./movements/movements.routes.ts";
import { productRoutes } from "./products/products.routes.ts";

export function createApp(db: AppDatabase) {
  const app = express();

  // Public routes. Everything after `requireSession` needs a valid session.
  app.use(healthRoutes(db));
  app.use(loginRoutes(db));

  app.use(requireSession(db));
  app.use(authRoutes(db));
  app.use(employeeRoutes(db));
  app.use(productRoutes(db));
  app.use(movementRoutes(db));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
