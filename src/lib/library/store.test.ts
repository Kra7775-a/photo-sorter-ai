/// <reference lib="dom" />
import "fake-indexeddb/auto";
import { afterEach, describe, expect, test } from "bun:test";

import { DB_NAME } from "../db";
import type { SyncStore } from "../sync/store";
import { allIndexedPhotos, openPhotoIndex, putIndexedPhotos } from "./store";
import type { IndexedPhoto } from "./types";

const { openStore } = await import("../sync/store");

const record = (
  id: string,
  runId: string,
  archivedName: string,
  embedding: number[],
): IndexedPhoto => ({
  id,
  runId,
  source: archivedName,
  archivedName,
  category: "nature",
  status: "sorted",
  score: 0.75,
  embedding: Int8Array.from(embedding),
  thumbnail: new Blob([id], { type: "image/jpeg" }),
  createdAt: 7,
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(new Error("IndexedDB cleanup failed"));
    request.onblocked = () => resolve();
  });
});

describe("photo index store", () => {
  test("round-trips indexed photos with Int8 embeddings and thumbnails", async () => {
    expect(await allIndexedPhotos()).toEqual([]);

    await putIndexedPhotos([
      record("run-1:nature/a", "run-1", "nature/a.jpg", [12, -34, 127]),
      record("run-2:city/b", "run-2", "city/b.jpg", [0, 64, -127]),
    ]);

    const all = await allIndexedPhotos();
    expect(all).toHaveLength(2);

    const first = all.find((entry) => entry.id === "run-1:nature/a");
    expect(first?.runId).toBe("run-1");
    expect(first?.source).toBe("nature/a.jpg");
    expect(first?.archivedName).toBe("nature/a.jpg");
    expect(first?.category).toBe("nature");
    expect(first?.status).toBe("sorted");
    expect(first?.score).toBe(0.75);
    expect(first?.createdAt).toBe(7);
    expect(Int8Array.from(first?.embedding ?? [])).toEqual(Int8Array.from([12, -34, 127]));
    expect(await first?.thumbnail?.text()).toBe("run-1:nature/a");
  });

  test("indexes records by run", async () => {
    await putIndexedPhotos([
      record("run-1:a", "run-1", "nature/a.jpg", [1, 2]),
      record("run-1:b", "run-1", "nature/b.jpg", [3, 4]),
      record("run-2:c", "run-2", "city/c.jpg", [5, 6]),
    ]);

    const db = await openPhotoIndex();
    try {
      const runOne = await db.getAllFromIndex("photoIndex", "byRun", "run-1");
      expect(runOne.map((entry) => entry.id).sort()).toEqual(["run-1:a", "run-1:b"]);
      expect(await db.getAllFromIndex("photoIndex", "byRun", "missing")).toEqual([]);
    } finally {
      db.close();
    }
  });

  test("leaves existing sync stores untouched", async () => {
    const sync: SyncStore = await openStore();
    try {
      await sync.putRuns([
        {
          clientRunId: "legacy",
          sourceName: "legacy.zip",
          createdAt: 1,
          counts: { sorted: 1, skipped: 0, errors: 0 },
          rows: [],
        },
      ]);
      await sync.putSettings({ labels: ["nature"], updatedAt: 3 });

      await putIndexedPhotos([record("run-1:a", "run-1", "nature/a.jpg", [9])]);

      const runs = await sync.getRuns();
      const settings = await sync.getSettings();
      const photos = await allIndexedPhotos();
      expect(runs.map((run) => run.clientRunId)).toEqual(["legacy"]);
      expect(settings).toEqual({ labels: ["nature"], updatedAt: 3 });
      expect(photos.map((entry) => entry.id)).toEqual(["run-1:a"]);
    } finally {
      sync.close();
    }
  });
});
