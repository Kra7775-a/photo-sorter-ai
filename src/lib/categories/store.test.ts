/// <reference lib="dom" />
import "fake-indexeddb/auto";
import { afterEach, describe, expect, test } from "bun:test";

import type { ReviewStore } from "../review/store";
import type { ReviewItem } from "../review/types";
import type { SyncStore } from "../sync/store";
import type { CategoryProfile, CategoryStore, Correction } from "./types";

const { openStore } = await import("../sync/store");
const { openReviewStore } = await import("../review/store");
const { openCategoryStore } = await import("./store");

const DB_NAME = "photo-sorter-sync";

const profile = (
  label: string,
  hint = "",
  exampleIds: string[] = [],
  updatedAt = 1,
): CategoryProfile => ({ label, hint, exampleIds, updatedAt });

const correction = (id: string, runId: string, from: string, to: string): Correction => ({
  id,
  runId,
  source: `${id}.jpg`,
  archivedName: `review/${id}.jpg`,
  from,
  to,
  at: 1,
});

const reviewItem = (id: string, runId: string, createdAt: number): ReviewItem => ({
  id,
  runId,
  source: `${id}.jpg`,
  archivedName: `review/${id}.jpg`,
  candidate: "nature",
  runnerUp: "city",
  score: 0.62,
  margin: 0.14,
  embedding: [0.6, 0.8],
  image: new Blob([id], { type: "image/jpeg" }),
  category: null,
  createdAt,
});

async function openRaw(version: number, seed = false): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, version);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("runs")) {
        db.createObjectStore("runs", { keyPath: "clientRunId" });
      }
      if (!db.objectStoreNames.contains("settings")) {
        db.createObjectStore("settings");
      }
      if (!db.objectStoreNames.contains("outbox")) {
        db.createObjectStore("outbox");
      }
      if (!db.objectStoreNames.contains("reviewItems")) {
        const items = db.createObjectStore("reviewItems", { keyPath: "id" });
        items.createIndex("byRun", "runId");
      }
      if (!db.objectStoreNames.contains("reviewArchives")) {
        db.createObjectStore("reviewArchives");
      }

      const tx = request.transaction;
      if (!seed || !tx) {
        return;
      }
      tx.objectStore("runs").put({
        clientRunId: "legacy-run",
        sourceName: "legacy.zip",
        createdAt: 1,
        counts: { sorted: 1, skipped: 0, errors: 0 },
        rows: [],
      });
      tx.objectStore("settings").put({ labels: ["nature"], updatedAt: 7 }, "current");
      tx.objectStore("outbox").put("legacy-run", "legacy-run");
      tx.objectStore("reviewItems").put(reviewItem("legacy-item", "legacy-run", 2));
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
  });
}

let store: CategoryStore | undefined;

afterEach(async () => {
  store?.close();
  store = undefined;
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(new Error("IndexedDB cleanup failed"));
    request.onblocked = () => resolve();
  });
});

describe("IndexedDB category store", () => {
  test("upgrades a seeded v2 database without losing runs or review items", async () => {
    const raw = await openRaw(2, true);
    raw.close();

    store = await openCategoryStore();

    const sync: SyncStore = await openStore();
    const review: ReviewStore = await openReviewStore();
    try {
      const runs = await sync.getRuns();
      expect(runs.map((run) => run.clientRunId)).toEqual(["legacy-run"]);
      expect(await sync.getSettings()).toEqual({ labels: ["nature"], updatedAt: 7 });
      expect(await sync.getOutbox()).toEqual(["legacy-run"]);
      const pending = await review.getPending("legacy-run");
      expect(pending.map((item) => item.id)).toEqual(["legacy-item"]);
    } finally {
      sync.close();
      review.close();
    }
  });

  test("a fresh v3 database also opens as the sync and review stores", async () => {
    store = await openCategoryStore();

    const sync: SyncStore = await openStore();
    const review: ReviewStore = await openReviewStore();
    try {
      await sync.putRuns([
        {
          clientRunId: "run-1",
          sourceName: "run.zip",
          createdAt: 1,
          counts: { sorted: 1, skipped: 0, errors: 0 },
          rows: [],
        },
      ]);
      await sync.putSettings({ labels: ["nature"], updatedAt: 3 });
      await sync.setOutbox(["run-1"]);
      await review.putRun("run-1", [reviewItem("i1", "run-1", 1)], new Blob(["zip"]));

      const runs = await sync.getRuns();
      expect(runs.map((run) => run.clientRunId)).toEqual(["run-1"]);
      expect(await sync.getSettings()).toEqual({ labels: ["nature"], updatedAt: 3 });
      expect(await sync.getOutbox()).toEqual(["run-1"]);
      const pending = await review.getPending("run-1");
      expect(pending.map((item) => item.id)).toEqual(["i1"]);
    } finally {
      sync.close();
      review.close();
    }
  });

  test("round-trips profiles and corrections", async () => {
    store = await openCategoryStore();
    expect(await store.all()).toEqual([]);
    expect(await store.corrections()).toEqual([]);

    await store.put(profile("nature", "outdoor scenes", ["i1"], 10));
    await store.put(profile("people", "portraits"));
    expect(await store.all()).toEqual([
      profile("nature", "outdoor scenes", ["i1"], 10),
      profile("people", "portraits"),
    ]);

    await store.record(correction("c1", "run-1", "buildings", "graphics"));
    await store.record(correction("c2", "run-2", "nature", "people"));
    expect(await store.corrections()).toEqual([
      correction("c1", "run-1", "buildings", "graphics"),
      correction("c2", "run-2", "nature", "people"),
    ]);
  });

  test("rename moves the profile key and rewrites from and to in every correction", async () => {
    store = await openCategoryStore();
    await store.put(profile("graphics", "logos", ["i1", "i2"], 5));
    await store.record(correction("c1", "run-1", "buildings", "graphics"));
    await store.record(correction("c2", "run-2", "graphics", "people"));
    await store.record(correction("c3", "run-2", "nature", "city"));

    await store.rename("graphics", "graphics-design");

    expect(await store.all()).toEqual([profile("graphics-design", "logos", ["i1", "i2"], 5)]);
    expect(await store.corrections()).toEqual([
      correction("c1", "run-1", "buildings", "graphics-design"),
      correction("c2", "run-2", "graphics-design", "people"),
      correction("c3", "run-2", "nature", "city"),
    ]);
  });

  test("rename of an unknown label changes nothing", async () => {
    store = await openCategoryStore();
    await store.put(profile("nature"));
    await store.record(correction("c1", "run-1", "natural", "nature"));

    await store.rename("missing", "other");

    expect(await store.all()).toEqual([profile("nature")]);
    expect(await store.corrections()).toEqual([correction("c1", "run-1", "natural", "nature")]);
  });

  test("addExample is idempotent and keeps existing profile fields", async () => {
    store = await openCategoryStore();
    await store.put(profile("nature", "outdoor scenes", [], 10));

    await store.addExample("nature", "i1");
    await store.addExample("nature", "i1");
    await store.addExample("nature", "i2");

    expect(await store.all()).toEqual([profile("nature", "outdoor scenes", ["i1", "i2"], 10)]);
  });

  test("addExample creates a profile for a label without one", async () => {
    store = await openCategoryStore();

    await store.addExample("people", "i9");
    await store.addExample("people", "i9");

    const profiles = await store.all();
    expect(profiles).toHaveLength(1);
    expect(profiles[0].label).toBe("people");
    expect(profiles[0].hint).toBe("");
    expect(profiles[0].exampleIds).toEqual(["i9"]);
  });

  test("deleteCorrections removes only the selected run", async () => {
    store = await openCategoryStore();
    await store.record(correction("c1", "run-1", "buildings", "graphics"));
    await store.record(correction("c2", "run-2", "nature", "people"));
    await store.record(correction("c3", "run-1", "nature", "graphics"));

    await store.deleteCorrections("run-1");

    expect(await store.corrections()).toEqual([correction("c2", "run-2", "nature", "people")]);
  });

  test("remove deletes the profile but keeps correction history", async () => {
    store = await openCategoryStore();
    await store.put(profile("nature"));
    await store.record(correction("c1", "run-1", "people", "nature"));

    await store.remove("nature");
    await store.remove("missing");

    expect(await store.all()).toEqual([]);
    expect(await store.corrections()).toEqual([correction("c1", "run-1", "people", "nature")]);
  });
});
