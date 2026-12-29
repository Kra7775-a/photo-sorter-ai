import { describe, expect, test } from "bun:test";

import { findSimilar, searchIndexedPhotos } from "./search";
import type { IndexedPhoto } from "./types";

const record = (id: string, embedding: readonly number[]): IndexedPhoto => ({
  id,
  runId: "run-1",
  source: `${id}.jpg`,
  archivedName: `nature/${id}.jpg`,
  category: "nature",
  status: "sorted",
  score: 0.5,
  embedding: Int8Array.from(embedding),
  createdAt: 7,
});

const ids = (photos: readonly IndexedPhoto[]): string[] => photos.map((photo) => photo.id);

describe("searchIndexedPhotos", () => {
  test("ranks by cosine similarity on Int8 embeddings scaled by 1/127", () => {
    const records = [
      record("perpendicular", [0, 127]),
      record("diagonal", [90, 90]),
      record("match", [127, 0]),
    ];

    expect(ids(searchIndexedPhotos(records, Int8Array.from([127, 0])))).toEqual([
      "match",
      "diagonal",
      "perpendicular",
    ]);
  });

  test("skips empty, zero-norm and mismatched embeddings", () => {
    const records = [
      record("empty", []),
      record("zero", [0, 0]),
      record("short", [127]),
      record("match", [127, 0]),
    ];

    expect(ids(searchIndexedPhotos(records, Int8Array.from([127, 0])))).toEqual(["match"]);
  });

  test("returns nothing for an empty or zero query", () => {
    const records = [record("match", [127, 0])];

    expect(searchIndexedPhotos(records, new Int8Array(0))).toEqual([]);
    expect(searchIndexedPhotos(records, Int8Array.from([0, 0]))).toEqual([]);
  });

  test("applies limit and offset with a deterministic tie-break", () => {
    const records = [
      record("c", [127, 0]),
      record("a", [127, 0]),
      record("d", [127, 0]),
      record("b", [127, 0]),
    ];
    const query = Int8Array.from([127, 0]);

    expect(ids(searchIndexedPhotos(records, query))).toEqual(["a", "b", "c", "d"]);
    expect(ids(searchIndexedPhotos(records, query, 2, 1))).toEqual(["b", "c"]);
    expect(ids(searchIndexedPhotos(records, query, 2, 10))).toEqual([]);
    expect(searchIndexedPhotos(records, query, 0)).toEqual([]);
    expect(ids(searchIndexedPhotos(records, query, 2, -3))).toEqual(["a", "b"]);
  });

  test("breaks ties by id with three or more equal scores and rejects negative limits", () => {
    const records = [record("c", [127, 0]), record("a", [127, 0]), record("b", [127, 0])];
    const query = Int8Array.from([127, 0]);

    expect(ids(searchIndexedPhotos(records, query))).toEqual(["a", "b", "c"]);
    expect(searchIndexedPhotos(records, query, -1)).toEqual([]);
  });

  test("defaults to 60 results", () => {
    const records = Array.from({ length: 61 }, (_, index) =>
      record(`p-${String(index).padStart(2, "0")}`, [127, 0]),
    );

    expect(searchIndexedPhotos(records, Int8Array.from([127, 0]))).toHaveLength(60);
  });
});

describe("findSimilar", () => {
  test("uses the stored embedding, excludes itself and ranks the rest", () => {
    const records = [
      record("self", [127, 0]),
      record("twin", [127, 0]),
      record("near", [90, 90]),
      record("far", [0, 127]),
    ];

    expect(ids(findSimilar(records, "self"))).toEqual(["twin", "near", "far"]);
  });

  test("returns nothing for an unknown id or an unusable source embedding", () => {
    const records = [record("empty", []), record("valid", [127, 0])];

    expect(findSimilar(records, "missing")).toEqual([]);
    expect(findSimilar(records, "empty")).toEqual([]);
  });

  test("limits results and defaults to 12", () => {
    const records = [
      record("self", [127, 0]),
      ...Array.from({ length: 13 }, (_, index) =>
        record(`other-${String(index).padStart(2, "0")}`, [127, 0]),
      ),
    ];

    expect(findSimilar(records, "self")).toHaveLength(12);
    expect(findSimilar(records, "self", 2)).toHaveLength(2);
  });

  test("skips unusable candidates and breaks ties by id", () => {
    const records = [
      record("self", [127, 0]),
      record("b", [127, 0]),
      record("empty", []),
      record("a", [127, 0]),
    ];

    expect(ids(findSimilar(records, "self"))).toEqual(["a", "b"]);
  });
});
