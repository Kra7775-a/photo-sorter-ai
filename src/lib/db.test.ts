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
  photoIndex: {
    key: string;
    value: unknown;
    indexes: { byRun: string; byArchivedName: string };
  };
  faces: { key: string; value: unknown; indexes: { byRun: string } };
  people: { key: string; value: unknown };
};

const STORES = [
  "categories",
  "corrections",
  "faces",
  "outbox",
  "people",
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
    expect(DB_VERSION).toBe(6);
  });

  test("creates the full v6 schema with key paths and indexes", async () => {
    const db = await openLocalDb<TestDb>();
    try {
      expect(db.version).toBe(6);
      expect(Array.from(db.objectStoreNames).sort() as string[]).toEqual(STORES);

      const runs = db.transaction("runs").objectStore("runs");
      const categories = db.transaction("categories").objectStore("categories");
      const reviewItems = db.transaction("reviewItems").objectStore("reviewItems");
      const corrections = db.transaction("corrections").objectStore("corrections");
      const photoIndex = db.transaction("photoIndex").objectStore("photoIndex");
      const faces = db.transaction("faces").objectStore("faces");
      const people = db.transaction("people").objectStore("people");

      expect(runs.keyPath).toBe("clientRunId");
      expect(categories.keyPath).toBe("label");
      expect(reviewItems.keyPath).toBe("id");
      expect(Array.from(reviewItems.indexNames)).toContain("byRun");
      expect(corrections.keyPath).toBe("id");
      expect(Array.from(corrections.indexNames)).toContain("byRun");
      expect(photoIndex.keyPath).toBe("id");
      expect(Array.from(photoIndex.indexNames)).toContain("byRun");
      expect(Array.from(photoIndex.indexNames)).toContain("byArchivedName");
      expect(faces.keyPath).toBe("photoId");
      expect(Array.from(faces.indexNames)).toContain("byRun");
      expect(people.keyPath).toBe("id");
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

  test("upgrades a seeded v4 database without losing data", async () => {
    const raw = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 4);
      request.onupgradeneeded = () => {
        const database = request.result;
        database.createObjectStore("runs", { keyPath: "clientRunId" });
        database.createObjectStore("settings");
        database.createObjectStore("outbox");
        const items = database.createObjectStore("reviewItems", { keyPath: "id" });
        items.createIndex("byRun", "runId");
        database.createObjectStore("reviewArchives");
        database.createObjectStore("categories", { keyPath: "label" });
        const corrections = database.createObjectStore("corrections", { keyPath: "id" });
        corrections.createIndex("byRun", "runId");
        const photoIndex = database.createObjectStore("photoIndex", { keyPath: "id" });
        photoIndex.createIndex("byRun", "runId");
        const tx = request.transaction;
        if (!tx) {
          return;
        }
        tx.objectStore("runs").put({ clientRunId: "legacy-run", createdAt: 1 });
        tx.objectStore("settings").put({ labels: ["nature"] }, "current");
        tx.objectStore("outbox").put("legacy-run", "legacy-run");
        tx.objectStore("photoIndex").put({
          id: "legacy:photo",
          runId: "legacy-run",
          source: "legacy.jpg",
          archivedName: "nature/legacy.jpg",
          category: "nature",
          status: "sorted",
          score: 0.5,
          embedding: new Int8Array([1]),
          createdAt: 1,
        });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
    });
    raw.close();

    const db = await openLocalDb<TestDb>();
    try {
      expect(db.version).toBe(6);
      expect(await db.get("runs", "legacy-run")).toEqual({
        clientRunId: "legacy-run",
        createdAt: 1,
      });
      expect(await db.get("settings", "current")).toEqual({ labels: ["nature"] });
      expect(await db.get("outbox", "legacy-run")).toBe("legacy-run");
      const photo = (await db.get("photoIndex", "legacy:photo")) as { archivedName: string };
      expect(photo.archivedName).toBe("nature/legacy.jpg");
      const photoIndex = db.transaction("photoIndex").objectStore("photoIndex");
      expect(Array.from(photoIndex.indexNames)).toContain("byArchivedName");
      expect(
        await db.getAllFromIndex("photoIndex", "byArchivedName", "nature/legacy.jpg"),
      ).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  test("upgrades a seeded v5 database keeping data and adding face stores", async () => {
    const raw = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 5);
      request.onupgradeneeded = () => {
        const database = request.result;
        database.createObjectStore("runs", { keyPath: "clientRunId" });
        database.createObjectStore("settings");
        database.createObjectStore("outbox");
        const items = database.createObjectStore("reviewItems", { keyPath: "id" });
        items.createIndex("byRun", "runId");
        database.createObjectStore("reviewArchives");
        database.createObjectStore("categories", { keyPath: "label" });
        const corrections = database.createObjectStore("corrections", { keyPath: "id" });
        corrections.createIndex("byRun", "runId");
        const photoIndex = database.createObjectStore("photoIndex", { keyPath: "id" });
        photoIndex.createIndex("byRun", "runId");
        photoIndex.createIndex("byArchivedName", "archivedName");
        const tx = request.transaction;
        if (!tx) {
          return;
        }
        tx.objectStore("runs").put({ clientRunId: "v5-run", createdAt: 2 });
        tx.objectStore("settings").put({ labels: ["city"] }, "current");
        tx.objectStore("photoIndex").put({
          id: "v5:photo",
          runId: "v5-run",
          source: "v5.jpg",
          archivedName: "city/v5.jpg",
          category: "city",
          status: "sorted",
          score: 0.6,
          embedding: new Int8Array([2]),
          createdAt: 2,
        });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
    });
    raw.close();

    const db = await openLocalDb<TestDb>();
    try {
      expect(db.version).toBe(6);
      expect(await db.get("runs", "v5-run")).toEqual({ clientRunId: "v5-run", createdAt: 2 });
      expect(await db.get("settings", "current")).toEqual({ labels: ["city"] });
      const photo = (await db.get("photoIndex", "v5:photo")) as { archivedName: string };
      expect(photo.archivedName).toBe("city/v5.jpg");

      const faces = db.transaction("faces").objectStore("faces");
      expect(faces.keyPath).toBe("photoId");
      expect(Array.from(faces.indexNames)).toContain("byRun");
      expect(db.transaction("people").objectStore("people").keyPath).toBe("id");
    } finally {
      db.close();
    }
  });
});
