import { and, desc, eq, lt } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "../db/database.ts";
import { employees, movements } from "../db/schema.ts";
import type { Employee } from "../employees/employees.ts";
import { HttpError } from "../errors.ts";
import type { Product } from "../products/products.ts";
import { queryNumber } from "../validation.ts";

type MovementRow = typeof movements.$inferSelect;

export type Movement = Omit<MovementRow, "productId" | "employeeId"> & {
  employee: Pick<Employee, "id" | "name">;
};

export const movementDetails = z.object({
  quantity: z.int().min(1).max(1_000_000),
  comment: z.string().trim().max(500).optional(),
});

export type MovementDetails = z.output<typeof movementDetails>;

export const historyPage = z.object({
  limit: queryNumber.pipe(z.int().max(200)).default(50),
  before: queryNumber.pipe(z.int()).optional(),
});

export type HistoryPage = z.output<typeof historyPage>;

/** Selects movements together with the employees who recorded them. */
function selectMovements(db: AppDatabase) {
  return db
    .select({
      id: movements.id,
      type: movements.type,
      quantity: movements.quantity,
      comment: movements.comment,
      createdAt: movements.createdAt,
      employee: { id: employees.id, name: employees.name },
    })
    .from(movements)
    .innerJoin(employees, eq(employees.id, movements.employeeId));
}

/**
 * Throws a `409` error and records nothing if the product is deactivated or a
 * withdrawal is larger than the stock level. Expects details that
 * `movementDetails` has validated. Call it in the immediate transaction that
 * read the product, so that its state and stock level are current.
 */
export function recordMovement(
  db: AppDatabase,
  type: MovementRow["type"],
  product: Product,
  employee: Employee,
  { quantity, comment }: MovementDetails,
): Movement {
  if (!product.active) {
    throw new HttpError(
      409,
      "PRODUCT_DEACTIVATED",
      "The product is deactivated",
    );
  }
  if (type === "withdrawal" && quantity > product.stockLevel) {
    throw new HttpError(
      409,
      "INSUFFICIENT_STOCK",
      `The stock level is ${product.stockLevel} ${product.unit}, which is less than the quantity`,
    );
  }

  const { id } = db
    .insert(movements)
    .values({
      productId: product.id,
      employeeId: employee.id,
      type,
      quantity,
      // A blank comment is the same as none.
      comment: comment || null,
      createdAt: new Date(),
    })
    .returning({ id: movements.id })
    .get();
  // The movement was just added, so it exists.
  return selectMovements(db).where(eq(movements.id, id)).get() as Movement;
}

/**
 * Returns up to `limit` movements of a product, newest first. With `before`,
 * only those older than the movement with this id. Ids only grow, so they give
 * the order even within one millisecond.
 */
export function listMovements(
  db: AppDatabase,
  product: Product,
  { limit, before }: HistoryPage,
): Movement[] {
  return selectMovements(db)
    .where(
      and(
        eq(movements.productId, product.id),
        before === undefined ? undefined : lt(movements.id, before),
      ),
    )
    .orderBy(desc(movements.id))
    .limit(limit)
    .all();
}
