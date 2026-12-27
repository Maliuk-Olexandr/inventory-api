import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const employees = sqliteTable("employees", {
  id: integer().primaryKey({ autoIncrement: true }),
  // Always lowercase, so the unique constraint ignores letter case.
  username: text().notNull().unique(),
  name: text().notNull(),
  role: text({ enum: ["admin", "storekeeper"] }).notNull(),
  active: integer({ mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  passwordHash: text("password_hash").notNull(),
});

export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  employeeId: integer("employee_id")
    .notNull()
    .references(() => employees.id),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

export const products = sqliteTable("products", {
  id: integer().primaryKey({ autoIncrement: true }),
  // Always uppercase, so the unique constraint ignores letter case.
  sku: text().notNull().unique(),
  name: text().notNull(),
  unit: text({ enum: ["pcs", "kg", "g", "l", "ml", "m"] }).notNull(),
  active: integer({ mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

// Never changed or deleted: a mistake is corrected with the opposite movement.
export const movements = sqliteTable(
  "movements",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id),
    type: text({ enum: ["receipt", "withdrawal"] }).notNull(),
    // Always positive. The type tells whether it adds to the stock level.
    quantity: integer().notNull(),
    comment: text(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("movements_product_id_index").on(table.productId)],
);
