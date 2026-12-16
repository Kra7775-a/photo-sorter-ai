/// <reference lib="dom" />
import "fake-indexeddb/auto";
import { afterEach, describe, expect, test } from "bun:test";

import { DB_NAME } from "../db";
import { allIndexedPhotos, putIndexedPhotos } from "../library/store";
import type { IndexedPhoto } from "../library/types";
import { updateIndexedCategory } from "./index-writer";

const record = (id: string, archivedName: string): IndexedPhoto => ({
  id,
  runId: "run-1",
  source: archivedName,
  archivedName,
  category: null,
  status: "review",
  score: 0.5,
  embedding: Int8Array.from([1]),
  createdAt: 1,
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(new Error("IndexedDB cleanup failed"));
    request.onblocked = () => resolve();
  });
});

describe("review index writer", () => {
  test("updates only the photo with the matching archived name", async () => {
    await putIndexedPhotos([
      record("run-1:review/i1.jpg", "review/i1.jpg"),
      record("run-1:review/i2.jpg", "review/i2.jpg"),
    ]);

    await updateIndexedCategory("review/i1.jpg", "food");

    const all = await allIndexedPhotos();
    expect(all.map((entry) => entry.category)).toEqual(["food", null]);
  });
});
