import { and, asc, eq, getTableColumns, ne, sql } from "drizzle-orm";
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

/** Strict, so that an attempt to change another field is not silently ignored. */
export const productChanges = z
  .strictObject({
    ...productDetails.shape,
    active: z.boolean(),
  })
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, {
    message: "Must have at least one of: name, sku, unit, active",
  });

export type ProductChanges = z.output<typeof productChanges>;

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

function skuTakenError(sku: string) {
  return new HttpError(409, "SKU_TAKEN", `SKU "${sku}" is already taken`);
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
    throw skuTakenError(sku);
  }
  return { ...product, stockLevel: 0 };
}

/** Whether a product other than this one has the SKU. */
function isSkuTaken(db: AppDatabase, sku: string, productId: number) {
  const other = db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.sku, sku), ne(products.id, productId)))
    .get();
  return other !== undefined;
}

function hasMovements(db: AppDatabase, productId: number) {
  const movement = db
    .select({ id: movements.id })
    .from(movements)
    .where(eq(movements.productId, productId))
    .limit(1)
    .get();
  return movement !== undefined;
}

/**
 * Throws a `409` error and changes nothing if the SKU is taken, the unit of a
 * product with movements would change or a product with stock would be
 * deactivated. Expects changes that `productChanges` has validated. Call it in
 * the immediate transaction that read the product, so that its stock level is
 * current.
 */
export function updateProduct(
  db: AppDatabase,
  product: Product,
  changes: ProductChanges,
): Product {
  const updated = { ...product, ...changes };
  if (isSkuTaken(db, updated.sku, product.id)) {
    throw skuTakenError(updated.sku);
  }
  if (updated.unit !== product.unit && hasMovements(db, product.id)) {
    throw new HttpError(
      409,
      "UNIT_IN_USE",
      "The unit cannot change after the first movement",
    );
  }
  if (!updated.active && product.stockLevel !== 0) {
    throw new HttpError(
      409,
      "PRODUCT_IN_STOCK",
      `The stock level is ${product.stockLevel} ${product.unit}, and only a product without stock can be deactivated`,
    );
  }

  db.update(products).set(changes).where(eq(products.id, product.id)).run();
  return updated;
}
