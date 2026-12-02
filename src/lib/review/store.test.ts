/// <reference lib="dom" />
import "fake-indexeddb/auto";
import { afterEach, describe, expect, test } from "bun:test";

import type { SyncStore } from "../sync/store";
import type { ReviewStore } from "./store";
import type { ReviewItem } from "./types";

const { openStore } = await import("../sync/store");
const { openReviewStore } = await import("./store");

const DB_NAME = "photo-sorter-sync";

let store: ReviewStore;

const item = (
  id: string,
  runId: string,
  createdAt: number,
  category: string | null = null,
): ReviewItem => ({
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
  category,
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
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
  });
}

async function seedV1(): Promise<void> {
  const db = await openRaw(1, true);
  db.close();
}

afterEach(async () => {
  store.close();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(new Error("IndexedDB cleanup failed"));
    request.onblocked = () => resolve();
  });
});

describe("IndexedDB review store", () => {
  test("upgrades a seeded v1 database without losing sync data", async () => {
    await seedV1();

    store = await openReviewStore();
    await store.putRun("run-2", [item("i1", "run-2", 2)], new Blob(["zip"]));
    const pending = await store.getPending("run-2");
    expect(pending.map((entry) => entry.id)).toEqual(["i1"]);

    const sync: SyncStore = await openStore();
    try {
      const runs = await sync.getRuns();
      expect(runs.map((run) => run.clientRunId)).toEqual(["legacy-run"]);
      expect(await sync.getSettings()).toEqual({ labels: ["nature"], updatedAt: 7 });
      expect(await sync.getOutbox()).toEqual(["legacy-run"]);
    } finally {
      sync.close();
    }
  });

  test("the sync store upgrade creates the review stores too", async () => {
    await seedV1();

    const sync = await openStore();
    sync.close();

    store = await openReviewStore();
    await store.putRun("run-3", [item("i1", "run-3", 3)], new Blob(["zip"]));
    const pending = await store.getPending("run-3");
    expect(pending.map((entry) => entry.id)).toEqual(["i1"]);
  });

  test("bulk puts and gets review items by run", async () => {
    store = await openReviewStore();
    const archive = new Blob(["archive"]);
    await store.putRun("a", [item("a-2", "a", 1), item("a-1", "a", 1)], archive);
    await store.putRun("b", [item("b-1", "b", 1)], archive);

    const pending = await store.getPending("a");
    expect(pending.map((entry) => entry.id).sort()).toEqual(["a-1", "a-2"]);
    expect(pending.find((entry) => entry.id === "a-1")?.archivedName).toBe("review/a-1.jpg");
    expect(await pending[0].image.text()).toBe(pending[0].id);
    const otherRun = await store.getPending("b");
    expect(otherRun.map((entry) => entry.id)).toEqual(["b-1"]);
    expect(await store.getPending("missing")).toEqual([]);
  });

  test("round-trips embeddings and accepts legacy items without them", async () => {
    store = await openReviewStore();
    const legacy = item("legacy-1", "review", 1) as Partial<ReviewItem>;

    delete legacy.embedding;
    await store.putRun(
      "review",
      [item("i1", "review", 1), legacy as ReviewItem],
      new Blob(["zip"]),
    );

    const pending = await store.getPending("review");
    expect(pending).toHaveLength(2);
    expect(pending.find((entry) => entry.id === "i1")?.embedding).toEqual([0.6, 0.8]);
    expect(pending.find((entry) => entry.id === "legacy-1")?.embedding).toBeUndefined();

    await store.setCategory("legacy-1", "nature");
    const afterUpdate = await store.getPending("review");
    const updated = afterUpdate.find((entry) => entry.id === "legacy-1");
    expect(updated?.category).toBe("nature");
    expect(updated?.embedding).toBeUndefined();
  });

  test("returns the most recent run with items, or null when empty", async () => {
    store = await openReviewStore();
    expect(await store.getLatestPendingRunId()).toBeNull();

    await store.putRun("old", [item("old-1", "old", 10)], new Blob(["old"]));
    await store.putRun("newest", [item("new-1", "newest", 30)], new Blob(["new"]));
    await store.putRun("middle", [item("mid-1", "middle", 20)], new Blob(["mid"]));

    expect(await store.getLatestPendingRunId()).toBe("newest");
  });

  test("setCategory updates one item and ignores unknown ids", async () => {
    store = await openReviewStore();
    await store.putRun("a", [item("a-1", "a", 1), item("a-2", "a", 1)], new Blob(["zip"]));

    await store.setCategory("a-1", "graphics");
    await store.setCategory("missing", "graphics");

    const pending = await store.getPending("a");
    const changed = pending.find((entry) => entry.id === "a-1");
    expect(changed?.category).toBe("graphics");
    expect(changed?.candidate).toBe("nature");
    expect(pending.find((entry) => entry.id === "a-2")?.category).toBeNull();
    expect(pending).toHaveLength(2);
  });

  test("clearRun removes only the selected run's items and archive", async () => {
    store = await openReviewStore();
    await store.putRun("a", [item("a-1", "a", 1)], new Blob(["zip-a"]));
    await store.putRun("b", [item("b-1", "b", 2)], new Blob(["zip-b"]));

    await store.clearRun("a");

    expect(await store.getPending("a")).toEqual([]);
    const remaining = await store.getPending("b");
    expect(remaining.map((entry) => entry.id)).toEqual(["b-1"]);
    expect(await store.getArchive("a")).toBeNull();
    const archive = await store.getArchive("b");
    expect(await archive?.text()).toBe("zip-b");
    expect(await store.getLatestPendingRunId()).toBe("b");
  });

  test("round-trips and overwrites the archive blob", async () => {
    store = await openReviewStore();
    expect(await store.getArchive("missing")).toBeNull();

    await store.putRun("a", [item("a-1", "a", 1)], new Blob(["first"]));
    const first = await store.getArchive("a");
    expect(await first?.text()).toBe("first");

    await store.putRun("a", [item("a-1", "a", 1)], new Blob(["second"]));
    const second = await store.getArchive("a");
    expect(await second?.text()).toBe("second");
  });
});
