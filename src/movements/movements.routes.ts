import express, { type Request, type Response, Router } from "express";
import { recheckSession, type SessionLocals } from "../auth/auth.routes.ts";
import type { AppDatabase } from "../db/database.ts";
import { getProduct } from "../products/products.routes.ts";
import { parseInput } from "../validation.ts";
import {
  historyPage,
  listMovements,
  type Movement,
  movementDetails,
  recordMovement,
} from "./movements.ts";

export function movementRoutes(db: AppDatabase) {
  const router = Router();

  const endpoints = [
    ["/products/:id/receipts", "receipt"],
    ["/products/:id/withdrawals", "withdrawal"],
  ] as const;

  for (const [path, type] of endpoints) {
    router.post(
      path,
      express.json(),
      (
        req: Request<{ id: string }>,
        res: Response<Movement, SessionLocals>,
      ) => {
        const details = parseInput(movementDetails, req.body);

        // Immediate, so that the product and its stock level do not change
        // between the checks and the write.
        const movement = db.transaction(
          () => {
            const employee = recheckSession(db, res);
            const product = getProduct(db, req.params.id);
            return recordMovement(db, type, product, employee, details);
          },
          { behavior: "immediate" },
        );
        res.status(201).json(movement);
      },
    );
  }

  router.get(
    "/products/:id/movements",
    (req: Request<{ id: string }>, res: Response<Movement[]>) => {
      const page = parseInput(historyPage, req.query);
      const product = getProduct(db, req.params.id);
      res.json(listMovements(db, product, page));
    },
  );

  return router;
}
