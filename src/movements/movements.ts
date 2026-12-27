import { z } from "zod";
import type { AppDatabase } from "../db/database.ts";
import { movements } from "../db/schema.ts";
import type { Employee } from "../employees/employees.ts";
import { HttpError } from "../errors.ts";
import type { Product } from "../products/products.ts";

type MovementRow = typeof movements.$inferSelect;

export type Movement = Omit<MovementRow, "productId" | "employeeId"> & {
  employee: Pick<Employee, "id" | "name">;
};

export const movementDetails = z.object({
  quantity: z.int().min(1).max(1_000_000),
  comment: z.string().trim().max(500).optional(),
});

export type MovementDetails = z.output<typeof movementDetails>;

/**
 * Throws a `409` error and records nothing if a withdrawal is larger than the
 * stock level. Expects details that `movementDetails` has validated. Call it in
 * the immediate transaction that read the product, so that its stock level is
 * current.
 */
export function recordMovement(
  db: AppDatabase,
  type: MovementRow["type"],
  product: Product,
  employee: Employee,
  { quantity, comment }: MovementDetails,
): Movement {
  if (type === "withdrawal" && quantity > product.stockLevel) {
    throw new HttpError(
      409,
      "INSUFFICIENT_STOCK",
      `The stock level is ${product.stockLevel} ${product.unit}, which is less than the quantity`,
    );
  }

  const { productId, employeeId, ...movement } = db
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
    .returning()
    .get();
  return { ...movement, employee: { id: employee.id, name: employee.name } };
}
