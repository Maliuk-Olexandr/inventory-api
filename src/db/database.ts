import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

export function openDatabase(path: string) {
  // SQLite creates the database file but not its directory.
  mkdirSync(dirname(path), { recursive: true });

  const client = new Database(path);
  client.pragma("journal_mode = WAL");
  client.pragma("foreign_keys = ON");

  return drizzle(client);
}

export type AppDatabase = ReturnType<typeof openDatabase>;
