import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { expect, onTestFinished, test } from "vitest";
import { openDatabase } from "./database.ts";

function openTemporaryDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "inventory-api-"));
  const path = join(directory, "data", "inventory.db");
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));

  const db = openDatabase(path);
  onTestFinished(() => {
    db.$client.close();
  });

  return { db, path };
}

test("creates the database file and its missing directory", () => {
  const { path } = openTemporaryDatabase();

  expect(existsSync(path)).toBe(true);
});

test("uses WAL mode and enforces foreign keys", () => {
  const { db } = openTemporaryDatabase();

  expect(db.get(sql`PRAGMA journal_mode`)).toEqual({ journal_mode: "wal" });
  expect(db.get(sql`PRAGMA foreign_keys`)).toEqual({ foreign_keys: 1 });
});
