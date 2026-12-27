import { asc, eq, getTableColumns, sql } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "../db/database.ts";
import { movements, products } from "../db/schema.ts";
import { HttpError } from "../errors.ts";

export type Product = typeof products.$inferSelect & {
  /** The receipts minus the withdrawals. Calculated, never stored. */
  stockLevel: number;
};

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

/** Selects products together with the stock level that their movements give. */
function selectProducts(db: AppDatabase) {
  return db
    .select({
      ...getTableColumns(products),
      stockLevel: sql<number>`coalesce(sum(case ${movements.type} when 'receipt' then ${movements.quantity} else -${movements.quantity} end), 0)`,
    })
    .from(products)
    .leftJoin(movements, eq(movements.productId, products.id))
    .groupBy(products.id);
}

/** Includes deactivated products. */
export function listProducts(db: AppDatabase): Product[] {
  return selectProducts(db).orderBy(asc(products.id)).all();
}

export function findProductById(
  db: AppDatabase,
  id: number,
): Product | undefined {
  return selectProducts(db).where(eq(products.id, id)).get();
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
    .get() as typeof products.$inferSelect | undefined;
  if (!product) {
    throw new HttpError(409, "SKU_TAKEN", `SKU "${sku}" is already taken`);
  }
  return { ...product, stockLevel: 0 };
}
