import { describe, expect, test } from "bun:test";

import { clusterDuplicates, duplicateClusters, filterLibrary, groupByDay } from "./grouping";
import type { IndexedPhoto } from "./types";

const record = (id: string, extra: Partial<IndexedPhoto> = {}): IndexedPhoto => ({
  id,
  runId: "run-1",
  source: `${id}.jpg`,
  archivedName: `nature/${id}.jpg`,
  category: "nature",
  status: "sorted",
  score: 0.5,
  embedding: Int8Array.from([127, 0]),
  createdAt: 7,
  ...extra,
});

/** Local noon-ish timestamps keep the calendar day stable in every time zone. */
const localTime = (year: number, month: number, day: number, hour = 12): number =>
  new Date(year, month - 1, day, hour).getTime();

const ids = (photos: readonly IndexedPhoto[]): string[] => photos.map((photo) => photo.id);

describe("groupByDay", () => {
  test("groups by local calendar day, newest day first, stable inside a group", () => {
    const records = [
      record("a", { takenAt: localTime(2025, 1, 2, 9) }),
      record("b", { takenAt: localTime(2025, 1, 3, 8) }),
      record("c", { takenAt: localTime(2025, 1, 2, 20) }),
    ];

    const groups = groupByDay(records);

    expect(groups.map((group) => group.key)).toEqual(["2025-01-03", "2025-01-02"]);
    expect(groups.map((group) => group.label)).toEqual(["January 3, 2025", "January 2, 2025"]);
    // `c` is later than `a` but came second in the input: the order is stable, not re-sorted.
    expect(groups.map((group) => ids(group.photos))).toEqual([["b"], ["a", "c"]]);
  });

  test("puts every undated photo in one Undated group at the end", () => {
    const records = [
      record("u1"),
      record("dated", { takenAt: localTime(2024, 5, 1) }),
      record("u2", { takenAt: Number.NaN }),
    ];

    const groups = groupByDay(records);

    expect(groups.map((group) => group.key)).toEqual(["2024-05-01", "undated"]);
    expect(groups[1]?.label).toBe("Undated");
    expect(ids(groups[1]?.photos ?? [])).toEqual(["u1", "u2"]);
  });

  test("returns no groups for an empty input", () => {
    expect(groupByDay([])).toEqual([]);
  });

  test("does not mutate the input order", () => {
    const records = [
      record("old", { takenAt: localTime(2020, 1, 1) }),
      record("new", { takenAt: localTime(2026, 1, 1) }),
    ];

    groupByDay(records);

    expect(ids(records)).toEqual(["old", "new"]);
  });
});

describe("filterLibrary", () => {
  const records = [
    record("a", { takenAt: localTime(2024, 6, 1), camera: "Canon EOS" }),
    record("b", { takenAt: localTime(2025, 6, 1), camera: "Canon EOS" }),
    record("c", { takenAt: localTime(2025, 7, 1), camera: "Pixel 8" }),
    record("d"),
  ];

  test("returns every record when no filter is set", () => {
    expect(ids(filterLibrary(records, {}))).toEqual(["a", "b", "c", "d"]);
    expect(ids(filterLibrary(records, { year: undefined, camera: undefined }))).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });

  test("filters by capture year in one pass", () => {
    expect(ids(filterLibrary(records, { year: 2025 }))).toEqual(["b", "c"]);
    expect(ids(filterLibrary(records, { year: 2024 }))).toEqual(["a"]);
  });

  test("filters by camera", () => {
    expect(ids(filterLibrary(records, { camera: "Canon EOS" }))).toEqual(["a", "b"]);
    expect(ids(filterLibrary(records, { camera: "Pixel 8" }))).toEqual(["c"]);
  });

  test("requires both filters when both are set", () => {
    expect(ids(filterLibrary(records, { year: 2025, camera: "Canon EOS" }))).toEqual(["b"]);
  });

  test("returns an empty list when nothing matches", () => {
    expect(filterLibrary(records, { year: 1999 })).toEqual([]);
    expect(filterLibrary(records, { camera: "Unknown" })).toEqual([]);
  });

  test("preserves input order", () => {
    expect(ids(filterLibrary(records, { year: 2025 }))).toEqual(["b", "c"]);
  });
});

describe("duplicateClusters", () => {
  test("clusters records with matching embeddings and skips unrelated ones", () => {
    const records = [
      record("original", { embedding: Int8Array.from([127, 0]) }),
      record("copy", { embedding: Int8Array.from([127, 0]) }),
      record("other", { embedding: Int8Array.from([0, 127]) }),
    ];

    const clusters = duplicateClusters(records);

    expect(clusters.map((cluster) => cluster.id)).toEqual(["original"]);
    expect(ids(clusters[0]?.photos ?? [])).toEqual(["original", "copy"]);
  });

  test("returns no clusters when nothing looks alike", () => {
    expect(
      duplicateClusters([
        record("left", { embedding: Int8Array.from([127, 0]) }),
        record("right", { embedding: Int8Array.from([0, 127]) }),
      ]),
    ).toEqual([]);
  });

  test("forwards a custom threshold", () => {
    const records = [
      record("left", { embedding: Int8Array.from([127, 0]) }),
      record("right", { embedding: Int8Array.from([0, 127]) }),
    ];

    expect(duplicateClusters(records, 0).map((cluster) => cluster.id)).toEqual(["left"]);
  });
});

describe("clusterDuplicates", () => {
  test("returns no clusters without duplicates", () => {
    expect(clusterDuplicates([record("a"), record("b")], new Map())).toEqual([]);
  });

  test("leads each cluster with its original and keeps members in record order", () => {
    const records = [record("original"), record("copy-1"), record("other"), record("copy-2")];
    // Map order differs from record order: the helper must follow the records.
    const duplicates = new Map([
      ["copy-2", "original"],
      ["copy-1", "original"],
    ]);

    const clusters = clusterDuplicates(records, duplicates);

    expect(clusters.map((cluster) => cluster.id)).toEqual(["original"]);
    expect(ids(clusters[0]?.photos ?? [])).toEqual(["original", "copy-1", "copy-2"]);
  });

  test("orders clusters by the position of their original in the records", () => {
    // Insertion order is b then a, but original a comes first in the records.
    const records = [record("b-dup"), record("a"), record("b"), record("a-dup")];
    const duplicates = new Map([
      ["b-dup", "b"],
      ["a-dup", "a"],
    ]);

    expect(clusterDuplicates(records, duplicates).map((cluster) => cluster.id)).toEqual(["a", "b"]);
  });

  test("ignores unknown originals and self-references", () => {
    const records = [record("a"), record("b")];
    const duplicates = new Map([
      ["b", "ghost"],
      ["a", "a"],
    ]);

    expect(clusterDuplicates(records, duplicates)).toEqual([]);
  });

  test("does not mutate the records or the duplicate map", () => {
    const records = [record("a"), record("b")];
    const duplicates = new Map([["b", "a"]]);

    clusterDuplicates(records, duplicates);

    expect(ids(records)).toEqual(["a", "b"]);
    expect([...duplicates]).toEqual([["b", "a"]]);
  });
});
