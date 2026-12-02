import { describe, expect, test } from "bun:test";

import { CLUSTER_THRESHOLD, clusterItems } from "./cluster";
import type { ReviewItem } from "./types";

function item(id: string, embedding?: number[], category: string | null = null): ReviewItem {
  return {
    id,
    runId: "run-1",
    source: `${id}.jpg`,
    archivedName: `review/${id}.jpg`,
    candidate: "people",
    runnerUp: null,
    score: 0.5,
    margin: null,
    // Legacy items have no embedding; the cast keeps that runtime shape honest.
    ...(embedding === undefined ? {} : { embedding }),
    image: new Blob(),
    category,
    createdAt: 1,
  } as ReviewItem;
}

/** Unit vector whose cosine with [1, 0] equals `similarity`. */
function withSimilarity(id: string, similarity: number): ReviewItem {
  return item(id, [similarity, Math.sqrt(1 - similarity * similarity)]);
}

function ids(cluster: { items: ReviewItem[] }): string[] {
  return cluster.items.map((entry) => entry.id);
}

describe("clusterItems", () => {
  test("groups identical normalized vectors into one cluster", () => {
    const a = item("a", [1, 0]);
    const b = item("b", [1, 0]);

    expect(clusterItems([a, b])).toEqual([{ id: "c-0", items: [a, b], centroid: [1, 0] }]);
  });

  test("splits orthogonal vectors", () => {
    const clusters = clusterItems([item("a", [1, 0]), item("b", [0, 1])]);

    expect(clusters).toHaveLength(2);
    expect(ids(clusters[0])).toEqual(["a"]);
    expect(ids(clusters[1])).toEqual(["b"]);
  });

  test("joins similarity just above the threshold", () => {
    const similarity = CLUSTER_THRESHOLD + 0.001;
    const clusters = clusterItems([item("a", [1, 0]), withSimilarity("b", similarity)]);

    expect(clusters).toHaveLength(1);
    expect(ids(clusters[0])).toEqual(["a", "b"]);
  });

  test("splits similarity just below the threshold", () => {
    const similarity = CLUSTER_THRESHOLD - 0.001;
    const clusters = clusterItems([item("a", [1, 0]), withSimilarity("b", similarity)]);

    expect(clusters).toHaveLength(2);
    expect(ids(clusters[0])).toEqual(["a"]);
    expect(ids(clusters[1])).toEqual(["b"]);
  });

  test("joins similarity exactly at the threshold", () => {
    const clusters = clusterItems([item("a", [1, 0]), withSimilarity("b", CLUSTER_THRESHOLD)]);

    expect(clusters).toHaveLength(1);
  });

  test("pins the threshold at 0.82", () => {
    expect(CLUSTER_THRESHOLD).toBe(0.82);
  });

  test("puts missing and empty embeddings in singleton clusters", () => {
    const missing = item("missing");
    const empty = item("empty", []);
    const normal = item("normal", [1, 0]);
    const clusters = clusterItems([missing, empty, normal]);

    expect(clusters).toHaveLength(3);
    expect(ids(clusters[0])).toEqual(["missing"]);
    expect(ids(clusters[1])).toEqual(["empty"]);
    expect(ids(clusters[2])).toEqual(["normal"]);
    expect(clusters[0].centroid).toEqual([]);
    expect(clusters[1].centroid).toEqual([]);
  });

  test("excludes resolved items from clustering entirely", () => {
    const first = item("first", [1, 0]);
    const resolved = item("resolved", [1, 0], "people");
    const last = item("last", [1, 0]);
    const clusters = clusterItems([first, resolved, last]);

    expect(clusters).toHaveLength(1);
    expect(ids(clusters[0])).toEqual(["first", "last"]);
  });

  test("returns no clusters when every item is resolved", () => {
    expect(clusterItems([item("a", [1, 0], "people")])).toEqual([]);
  });

  test("normalizes the centroid of a cluster", () => {
    const clusters = clusterItems([item("a", [1, 0]), withSimilarity("b", 0.9)]);
    const centroid = clusters[0].centroid;
    const rawMean = [(1 + 0.9) / 2, Math.sqrt(1 - 0.9 * 0.9) / 2];

    expect(Math.hypot(...centroid)).toBeCloseTo(1);
    expect(centroid).not.toEqual(rawMean);
  });

  test("keeps the original item order within clusters and by first appearance", () => {
    const clusters = clusterItems([
      item("a", [1, 0]),
      item("b", [0, 1]),
      item("c", [1, 0]),
      item("d", [0, 1]),
    ]);

    expect(clusters.map(ids)).toEqual([
      ["a", "c"],
      ["b", "d"],
    ]);
  });

  test("assigns deterministic ids by final cluster index", () => {
    const items = [item("a", [1, 0]), item("b", [0, 1]), item("c", [1, 0])];

    expect(clusterItems(items).map((cluster) => cluster.id)).toEqual(["c-0", "c-1"]);
    expect(clusterItems(items)).toEqual(clusterItems(items));
  });
});
