/// <reference lib="dom" />
import "fake-indexeddb/auto";
import { afterEach, describe, expect, test } from "bun:test";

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
  photoIndex: { key: string; value: unknown; indexes: { byRun: string } };
};

const STORES = [
  "categories",
  "corrections",
  "outbox",
  "photoIndex",
  "reviewArchives",
  "reviewItems",
  "runs",
  "settings",
];

afterEach(async () => {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(new Error("IndexedDB cleanup failed"));
    request.onblocked = () => resolve();
  });
});

describe("openLocalDb", () => {
  test("uses the shared database name and version", () => {
    expect(DB_NAME).toBe("photo-sorter-sync");
    expect(DB_VERSION).toBe(4);
  });

  test("creates the full v4 schema with key paths and indexes", async () => {
    const db = await openLocalDb<TestDb>();
    try {
      expect(db.version).toBe(4);
      expect(Array.from(db.objectStoreNames).sort() as string[]).toEqual(STORES);

      const runs = db.transaction("runs").objectStore("runs");
      const categories = db.transaction("categories").objectStore("categories");
      const reviewItems = db.transaction("reviewItems").objectStore("reviewItems");
      const corrections = db.transaction("corrections").objectStore("corrections");
      const photoIndex = db.transaction("photoIndex").objectStore("photoIndex");

      expect(runs.keyPath).toBe("clientRunId");
      expect(categories.keyPath).toBe("label");
      expect(reviewItems.keyPath).toBe("id");
      expect(Array.from(reviewItems.indexNames)).toContain("byRun");
      expect(corrections.keyPath).toBe("id");
      expect(Array.from(corrections.indexNames)).toContain("byRun");
      expect(photoIndex.keyPath).toBe("id");
      expect(Array.from(photoIndex.indexNames)).toContain("byRun");
    } finally {
      db.close();
    }
  });

  test("can be opened a second time without recreating stores", async () => {
    const first = await openLocalDb();
    first.close();

    const second = await openLocalDb<TestDb>();
    try {
      expect(Array.from(second.objectStoreNames).sort() as string[]).toEqual(STORES);
    } finally {
      second.close();
    }
  });

  test("upgrades a seeded v3 database without losing data", async () => {
    const raw = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 3);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains("runs")) {
          database.createObjectStore("runs", { keyPath: "clientRunId" });
        }
        if (!database.objectStoreNames.contains("settings")) {
          database.createObjectStore("settings");
        }
        if (!database.objectStoreNames.contains("outbox")) {
          database.createObjectStore("outbox");
        }
        if (!database.objectStoreNames.contains("reviewItems")) {
          const items = database.createObjectStore("reviewItems", { keyPath: "id" });
          items.createIndex("byRun", "runId");
        }
        if (!database.objectStoreNames.contains("reviewArchives")) {
          database.createObjectStore("reviewArchives");
        }
        if (!database.objectStoreNames.contains("categories")) {
          database.createObjectStore("categories", { keyPath: "label" });
        }
        if (!database.objectStoreNames.contains("corrections")) {
          const corrections = database.createObjectStore("corrections", { keyPath: "id" });
          corrections.createIndex("byRun", "runId");
        }
        const tx = request.transaction;
        if (!tx) {
          return;
        }
        tx.objectStore("runs").put({ clientRunId: "legacy-run", createdAt: 1 });
        tx.objectStore("settings").put({ labels: ["nature"] }, "current");
        tx.objectStore("outbox").put("legacy-run", "legacy-run");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
    });
    raw.close();

    const db = await openLocalDb<TestDb>();
    try {
      expect(db.version).toBe(4);
      expect(await db.get("runs", "legacy-run")).toEqual({
        clientRunId: "legacy-run",
        createdAt: 1,
      });
      expect(await db.get("settings", "current")).toEqual({ labels: ["nature"] });
      expect(await db.get("outbox", "legacy-run")).toBe("legacy-run");
      expect(db.objectStoreNames.contains("photoIndex")).toBe(true);
    } finally {
      db.close();
    }
  });
});
