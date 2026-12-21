import { afterEach, describe, expect, test } from "bun:test";

import type { Score } from "../model/protocol";
import { sortArchive } from "./sort";
import { closeReaders, makeArchive, readArchive } from "./sort-test-helpers";

afterEach(closeReaders);

/** Confident stub with a clear runner-up so the decision stays out of review. */
const scoresFor = (label: string, score: number): Score[] => [
  { label, score },
  { label: "other", score: score - 0.4 },
];

const withEmbedding = (scores: Score[], embedding: readonly number[]) => ({
  scores,
  ms: 1,
  embedding: [...embedding],
});

const UNSURE_SCORES: Score[] = [
  { label: "buildings", score: 0.5 },
  { label: "graphics", score: 0.3 },
];
const CLEAR_SCORES: Score[] = [
  { label: "people", score: 0.9 },
  { label: "buildings", score: 0.1 },
];

describe("sortArchive duplicates", () => {
  test("routes a near-duplicate into duplicates/ and keeps the distinct image", async () => {
    const input = await makeArchive([
      { name: "a/first.jpg", data: "first" },
      { name: "b/second.jpg", data: "second" },
      { name: "c/distinct.jpg", data: "distinct" },
    ]);
    const embeddings: Record<string, number[]> = {
      first: [1, 0],
      second: [1, 0.01],
      distinct: [0, 1],
    };
    const result = await sortArchive(input, ["people"], async (image) =>
      withEmbedding(scoresFor("people", 0.9), embeddings[await image.text()]),
    );

    const { names } = await readArchive(result.blob);

    expect(names).toEqual([
      "duplicates/second.jpg",
      "people/distinct.jpg",
      "people/first.jpg",
      "report.csv",
    ]);
    expect(result.report[1]).toMatchObject({
      source: "b/second.jpg",
      archivedName: "duplicates/second.jpg",
      category: "duplicates",
      candidate: "people",
      score: 0.9,
      margin: 0.4,
      status: "sorted",
      error: "near-duplicate of people/first.jpg",
    });
    expect(result.counts).toEqual({ errors: 0, skipped: 0, sorted: 3, review: 0 });
  });

  test("routes exact byte duplicates into duplicates/ with unique names", async () => {
    const input = await makeArchive([
      { name: "a/copy.jpg", data: "same" },
      { name: "b/copy.jpg", data: "same" },
      { name: "c/copy.jpg", data: "same" },
    ]);
    const result = await sortArchive(input, ["people"], async () =>
      withEmbedding(scoresFor("people", 0.9), [1, 0]),
    );

    const { names } = await readArchive(result.blob);

    expect(names).toEqual([
      "duplicates/copy (2).jpg",
      "duplicates/copy.jpg",
      "people/copy.jpg",
      "report.csv",
    ]);
    expect(result.report.map((row) => row.error)).toEqual([
      "",
      "exact duplicate of people/copy.jpg",
      "exact duplicate of people/copy.jpg",
    ]);
    expect(result.counts).toEqual({ errors: 0, skipped: 0, sorted: 3, review: 0 });
  });

  test("keeps review photos and their lookalikes out of duplicates/", async () => {
    const input = await makeArchive([
      { name: "a/uncertain.jpg", data: "uncertain" },
      { name: "b/lookalike.jpg", data: "lookalike" },
      { name: "c/clear.jpg", data: "clear" },
      { name: "d/clear-review.jpg", data: "clear-review" },
    ]);
    const classify = async (image: Blob) => {
      const text = await image.text();

      if (text === "uncertain") {
        return withEmbedding(UNSURE_SCORES, [1, 0]);
      }

      if (text === "lookalike") {
        return withEmbedding(CLEAR_SCORES, [1, 0]);
      }

      if (text === "clear-review") {
        return withEmbedding(UNSURE_SCORES, [0, 1]);
      }

      return withEmbedding(CLEAR_SCORES, [0, 1]);
    };
    const result = await sortArchive(input, ["buildings", "graphics", "people"], classify);

    const { names } = await readArchive(result.blob);

    expect(names).toEqual([
      "people/clear.jpg",
      "people/lookalike.jpg",
      "report.csv",
      "review/clear-review.jpg",
      "review/uncertain.jpg",
    ]);
    expect(names.some((name) => name.startsWith("duplicates/"))).toBe(false);
    expect(result.counts).toEqual({ errors: 0, skipped: 0, sorted: 2, review: 2 });
  });
});
