import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { openDatabase } from "../db/database.ts";

/** Opens an empty in-memory database with the real migrations applied. */
export function openTestDatabase() {
  const db = openDatabase(":memory:");
  migrate(db, { migrationsFolder: "./drizzle" });
  return db;
}
