import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "../db/database.ts";
import { products } from "../db/schema.ts";
import { HttpError } from "../errors.ts";

export type Product = typeof products.$inferSelect;

export const productDetails = z.object({
  name: z.string().trim().min(1, "Must not be empty").max(100),
  sku: z
    .string()
    .regex(
      /^[A-Za-z0-9._/-]{1,50}$/,
      "Must be 1-50 characters: Latin letters, digits, '.', '_', '-' or '/'",
    )
    .toUpperCase(),
  unit: z.enum(products.unit.enumValues),
});

export type ProductDetails = z.output<typeof productDetails>;

/** Includes deactivated products. */
export function listProducts(db: AppDatabase): Product[] {
  return db.select().from(products).orderBy(asc(products.id)).all();
}

export function findProductById(
  db: AppDatabase,
  id: number,
): Product | undefined {
  return db.select().from(products).where(eq(products.id, id)).get();
}

/**
 * Throws a `409` error and adds nothing if the SKU is taken. Expects details
 * that `productDetails` has validated.
 */
export function createProduct(
  db: AppDatabase,
  { name, sku, unit }: ProductDetails,
): Product {
  const product = db
    .insert(products)
    .values({ name, sku, unit, createdAt: new Date() })
    .onConflictDoNothing({ target: products.sku })
    .returning()
    .get() as Product | undefined;
  if (!product) {
    throw new HttpError(409, "SKU_TAKEN", `SKU "${sku}" is already taken`);
  }
  return product;
}
