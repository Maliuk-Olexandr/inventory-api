import express, { type Request, type Response, Router } from "express";
import { recheckSession, type SessionLocals } from "../auth/auth.routes.ts";
import type { AppDatabase } from "../db/database.ts";
import { HttpError } from "../errors.ts";
import { parseId, parseInput } from "../validation.ts";
import {
  createProduct,
  findProductById,
  listProducts,
  type Product,
  productChanges,
  productDetails,
  updateProduct,
} from "./products.ts";

/** Finds the product whose id is in the URL or throws a `404` error. */
export function getProduct(db: AppDatabase, id: string): Product {
  const productId = parseId(id);
  const product =
    productId === undefined ? undefined : findProductById(db, productId);
  if (!product) {
    throw new HttpError(404, "PRODUCT_NOT_FOUND", "Product not found");
  }
  return product;
}

export function productRoutes(db: AppDatabase) {
  const router = Router();

  router.get("/products", (_req, res) => {
    res.json(listProducts(db));
  });

  router.post(
    "/products",
    express.json(),
    (req, res: Response<Product, SessionLocals>) => {
      const details = parseInput(productDetails, req.body);

      recheckSession(db, res);
      res.status(201).json(createProduct(db, details));
    },
  );

  router.get("/products/:id", (req: Request<{ id: string }>, res) => {
    res.json(getProduct(db, req.params.id));
  });

  router.patch(
    "/products/:id",
    express.json(),
    (req: Request<{ id: string }>, res: Response<Product, SessionLocals>) => {
      const changes = parseInput(productChanges, req.body);

      // Immediate, so that nothing changes between the checks and the update.
      const product = db.transaction(
        () => {
          recheckSession(db, res);
          return updateProduct(db, getProduct(db, req.params.id), changes);
        },
        { behavior: "immediate" },
      );
      res.json(product);
    },
  );

  return router;
}
