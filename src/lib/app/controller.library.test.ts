/// <reference lib="dom" />
import "fake-indexeddb/auto";
import { afterEach, describe, expect, test } from "bun:test";

import { DB_NAME } from "../db";
import { putIndexedPhotos } from "../library/store";
import type { IndexedPhoto } from "../library/types";
import { harness } from "./controller.test-helpers";

const photo = (id: string, embedding: number[], createdAt: number): IndexedPhoto => ({
  id,
  runId: "run-1",
  source: `${id}.jpg`,
  archivedName: `nature/${id}.jpg`,
  category: "nature",
  status: "sorted",
  score: 0.5,
  embedding: Int8Array.from(embedding),
  createdAt,
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(new Error("IndexedDB cleanup failed"));
    request.onblocked = () => resolve();
  });
});

describe("app controller local library", () => {
  test("loadLibrary returns indexed photos newest first", async () => {
    const h = harness();
    await putIndexedPhotos([photo("old", [127, 0], 1), photo("new", [0, 127], 2)]);

    const loaded = await h.app.loadLibrary();
    expect(loaded.map((entry) => entry.id)).toEqual(["new", "old"]);
  });

  test("searchLibrary embeds the query with the shared engine", async () => {
    const h = harness();
    h.embedText.mockImplementation(async () => [1, 0]);
    await putIndexedPhotos([photo("far", [0, 127], 1), photo("near", [127, 0], 2)]);

    const found = await h.app.searchLibrary("a dog");
    expect(found.map((entry) => entry.id)).toEqual(["near", "far"]);
    expect(h.embedText).toHaveBeenCalledWith("a dog");
  });

  test("findSimilarPhotos uses a stored embedding and excludes the source", async () => {
    const h = harness();
    await putIndexedPhotos([
      photo("self", [127, 0], 1),
      photo("twin", [127, 0], 2),
      photo("far", [0, 127], 3),
    ]);

    const similar = await h.app.findSimilarPhotos("self");
    expect(similar.map((entry) => entry.id)).toEqual(["twin", "far"]);
  });
});
