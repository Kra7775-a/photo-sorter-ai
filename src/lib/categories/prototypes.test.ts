import { describe, expect, test } from "bun:test";

import type { IndexedPhoto } from "../library/types";
import { blendLabelEmbedding, categoryPrototypes } from "./prototypes";
import type { Correction } from "./types";

const photo = (
  id: string,
  values: readonly number[],
  overrides: Partial<IndexedPhoto> = {},
): IndexedPhoto => ({
  id,
  runId: "run-1",
  source: `${id}.jpg`,
  archivedName: `review/${id}.jpg`,
  category: "people",
  status: "sorted",
  score: 0.5,
  embedding: Int8Array.from(values),
  createdAt: 1,
  ...overrides,
});

const correction = (id: string, to: string, overrides: Partial<Correction> = {}): Correction => ({
  id: `c-${id}`,
  runId: "run-1",
  source: `${id}.jpg`,
  archivedName: `review/${id}.jpg`,
  from: "people",
  to,
  at: 1,
  ...overrides,
});

const corrected = (ids: readonly string[], to: string): Correction[] =>
  ids.map((id) => correction(id, to));

describe("categoryPrototypes", () => {
  test("returns no prototype below the default minimum of three examples", () => {
    expect(
      categoryPrototypes(
        [photo("a", [127, 0]), photo("b", [0, 127])],
        corrected(["a", "b"], "food"),
      ),
    ).toEqual({});
  });

  test("honours a custom minimum", () => {
    const prototypes = categoryPrototypes(
      [photo("a", [127, 0]), photo("b", [0, 127])],
      corrected(["a", "b"], "food"),
      2,
    );

    expect(Object.keys(prototypes)).toEqual(["food"]);
  });

  test("averages normalized dequantized vectors and normalizes the mean", () => {
    const prototypes = categoryPrototypes(
      [photo("a", [127, 0]), photo("b", [0, 127]), photo("c", [0, 127])],
      corrected(["a", "b", "c"], "food"),
    );
    const vector = prototypes.food;

    expect(vector).toHaveLength(2);
    expect(vector[0]).toBeCloseTo(1 / Math.sqrt(5), 10);
    expect(vector[1]).toBeCloseTo(2 / Math.sqrt(5), 10);
    expect(Math.hypot(...vector)).toBeCloseTo(1, 10);
  });

  test("normalizes each example before averaging, not the raw magnitudes", () => {
    const prototypes = categoryPrototypes(
      [photo("a", [127, 0]), photo("b", [0, 63]), photo("c", [0, 127])],
      corrected(["a", "b", "c"], "food"),
    );

    // [1,0], [0,1], [0,1] average to [1/3, 2/3] -> [1/sqrt(5), 2/sqrt(5)].
    expect(prototypes.food[0]).toBeCloseTo(1 / Math.sqrt(5), 10);
    expect(prototypes.food[1]).toBeCloseTo(2 / Math.sqrt(5), 10);
  });

  test("counts distinct photos, not repeated corrections", () => {
    const records = [photo("a", [127, 0]), photo("b", [0, 127])];

    expect(
      categoryPrototypes(records, [
        correction("a", "food"),
        correction("a", "food"),
        correction("b", "food"),
        correction("b", "food"),
      ]),
    ).toEqual({});

    expect(
      categoryPrototypes(
        records,
        [correction("a", "food"), correction("a", "food"), correction("b", "food")],
        2,
      ).food,
    ).toHaveLength(2);
  });

  test("uses correction.to as the target label, not the stored category", () => {
    const records = ["a", "b", "c"].map((id) => photo(id, [127, 0], { category: "nature" }));

    expect(categoryPrototypes(records, corrected(["a", "b", "c"], "food"))).toHaveProperty("food");
    expect(categoryPrototypes(records, corrected(["a", "b", "c"], "food"))).not.toHaveProperty(
      "nature",
    );
  });

  test("keeps the target of a migrated correction after a label rename", () => {
    const records = ["a", "b", "c"].map((id) => photo(id, [127, 0]));
    const corrections = ["a", "b", "c"].map((id) => correction(id, "food", { from: "old-food" }));

    const prototypes = categoryPrototypes(records, corrections);

    expect(Object.keys(prototypes)).toEqual(["food"]);
    expect(prototypes).not.toHaveProperty("old-food");
  });

  test("ignores records without a matching correction", () => {
    const records = [
      photo("a", [127, 0]),
      photo("b", [127, 0]),
      photo("c", [127, 0]),
      photo("d", [0, 127]),
    ];

    const prototypes = categoryPrototypes(records, corrected(["a", "b", "c"], "food"));

    expect(prototypes.food[0]).toBeCloseTo(1, 10);
    expect(prototypes.food[1]).toBeCloseTo(0, 10);
  });

  test("matches a record by its source or by its archived name", () => {
    const records = ["a", "b", "c"].map((id) => photo(id, [127, 0]));
    const corrections = [
      correction("a", "food", { archivedName: "review/other.jpg" }),
      correction("other", "food", { source: "b.jpg" }),
      correction("c", "food"),
    ];

    expect(Object.keys(categoryPrototypes(records, corrections))).toEqual(["food"]);
  });

  test("skips corrections with an empty or null target", () => {
    const records = ["a", "b", "c", "d"].map((id) => photo(id, [127, 0]));

    expect(
      Object.keys(
        categoryPrototypes(records, [
          ...corrected(["a", "b", "c"], "food"),
          correction("d", ""),
          correction("a", null as unknown as string),
        ]),
      ),
    ).toEqual(["food"]);

    expect(
      categoryPrototypes(records, [
        correction("a", ""),
        correction("b", null as unknown as string),
      ]),
    ).toEqual({});
  });

  test("skips empty embeddings", () => {
    const records = [photo("a", [127, 0]), photo("b", [0, 127]), photo("c", [])];

    expect(categoryPrototypes(records, corrected(["a", "b", "c"], "food"))).toEqual({});
  });

  test("skips embeddings whose dimensions do not match the label", () => {
    const records = [photo("a", [127, 0]), photo("b", [0, 127]), photo("c", [127, 0, 0])];

    expect(categoryPrototypes(records, corrected(["a", "b", "c"], "food"))).toEqual({});
  });

  test("does not mutate the stored embeddings", () => {
    const embedding = Int8Array.from([127, 0]);
    categoryPrototypes([photo("a", [127, 0], { embedding })], corrected(["a"], "food"), 1);

    expect([...embedding]).toEqual([127, 0]);
  });
});

describe("blendLabelEmbedding", () => {
  test("blends text and prototype with 0.7/0.3 weights and normalizes", () => {
    const result = blendLabelEmbedding([1, 0], [0, 1]);
    const norm = Math.hypot(0.7, 0.3);

    expect(result[0]).toBeCloseTo(0.7 / norm, 10);
    expect(result[1]).toBeCloseTo(0.3 / norm, 10);
    expect(Math.hypot(...result)).toBeCloseTo(1, 10);
  });

  test("normalizes the raw blend even when inputs are not unit vectors", () => {
    const result = blendLabelEmbedding([3, 4], [0, 5]);
    const norm = Math.hypot(0.7 * 3, 0.7 * 4 + 0.3 * 5);

    expect(result[0]).toBeCloseTo((0.7 * 3) / norm, 10);
    expect(result[1]).toBeCloseTo((0.7 * 4 + 0.3 * 5) / norm, 10);
  });

  test("returns the text vector unchanged when there is no prototype", () => {
    const text = [1, 2, 3];

    expect(blendLabelEmbedding(text, undefined)).toEqual([1, 2, 3]);
    expect(text).toEqual([1, 2, 3]);
  });

  test("returns the text vector unchanged when dimensions differ", () => {
    expect(blendLabelEmbedding([1, 2, 3], [1, 2])).toEqual([1, 2, 3]);
    expect(blendLabelEmbedding([], [1])).toEqual([]);
  });

  test("returns zeros when the blended vector has no magnitude", () => {
    expect(blendLabelEmbedding([0, 0], [0, 0])).toEqual([0, 0]);
  });

  test("does not mutate its inputs", () => {
    const text = [3, 4];
    const prototype = [0, 5];

    blendLabelEmbedding(text, prototype);

    expect(text).toEqual([3, 4]);
    expect(prototype).toEqual([0, 5]);
  });
});
