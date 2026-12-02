import "fake-indexeddb/auto";
import { describe, expect, test } from "bun:test";

import type { DBSchema } from "idb";

import { DB_NAME, DB_VERSION, openLocalDb } from "./db";

type TestDb = DBSchema & {
  runs: { key: string; value: unknown };
  settings: { key: string; value: unknown };
  outbox: { key: string; value: unknown };
  reviewItems: { key: string; value: unknown; indexes: { byRun: string } };
  reviewArchives: { key: string; value: unknown };
  categories: { key: string; value: unknown };
  corrections: { key: string; value: unknown; indexes: { byRun: string } };
};

const STORES = [
  "categories",
  "corrections",
  "outbox",
  "reviewArchives",
  "reviewItems",
  "runs",
  "settings",
];

describe("openLocalDb", () => {
  test("uses the shared database name and version", () => {
    expect(DB_NAME).toBe("photo-sorter-sync");
    expect(DB_VERSION).toBe(3);
  });

  test("creates the full v3 schema with key paths and indexes", async () => {
    const db = await openLocalDb<TestDb>();

    expect(db.version).toBe(3);
    expect(Array.from(db.objectStoreNames).sort() as string[]).toEqual(STORES);

    const runs = db.transaction("runs").objectStore("runs");
    const categories = db.transaction("categories").objectStore("categories");
    const reviewItems = db.transaction("reviewItems").objectStore("reviewItems");
    const corrections = db.transaction("corrections").objectStore("corrections");

    expect(runs.keyPath).toBe("clientRunId");
    expect(categories.keyPath).toBe("label");
    expect(reviewItems.keyPath).toBe("id");
    expect(Array.from(reviewItems.indexNames)).toContain("byRun");
    expect(corrections.keyPath).toBe("id");
    expect(Array.from(corrections.indexNames)).toContain("byRun");

    db.close();
  });

  test("can be opened a second time without recreating stores", async () => {
    const first = await openLocalDb();
    first.close();

    const second = await openLocalDb<TestDb>();
    expect(Array.from(second.objectStoreNames).sort() as string[]).toEqual(STORES);
    second.close();
  });
});
