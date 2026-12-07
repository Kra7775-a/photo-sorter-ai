import "fake-indexeddb/auto";
import { describe, expect, test } from "bun:test";

import { openCategoryStore } from "../categories/store";
import { createReviewController } from "./controller";
import type { ReviewStore } from "./store";
import { SUGGESTION_THRESHOLD, suggestibleIds } from "./suggestions";
import type { ReviewItem } from "./types";

const CLOCK = 1_700_000_000_000;

function item(id: string, overrides: Partial<ReviewItem> = {}): ReviewItem {
  return {
    id,
    runId: "run-1",
    source: `${id}.jpg`,
    archivedName: `review/${id}.jpg`,
    candidate: "nature",
    runnerUp: "documents",
    score: 0.42,
    margin: 0.1,
    embedding: [1, 0],
    image: new Blob(["image"]),
    category: null,
    createdAt: CLOCK,
    ...overrides,
  };
}

describe("suggestibleIds", () => {
  test("keeps unresolved items at or above the threshold in their original order", () => {
    const items = [
      item("above", { score: 0.7 }),
      item("exact", { score: SUGGESTION_THRESHOLD }),
      item("below", { score: 0.49 }),
      item("resolved", { score: 0.9, category: "people" }),
      item("nan", { score: Number.NaN }),
    ];

    expect(SUGGESTION_THRESHOLD).toBe(0.5);
    expect(suggestibleIds(items)).toEqual(["above", "exact"]);
  });

  test("ignores null scores and uses an explicit threshold", () => {
    const items = [
      item("high", { score: 0.8 }),
      item("null", { score: null as unknown as number }),
      item("mid", { score: 0.6 }),
    ];

    expect(suggestibleIds(items, 0.75)).toEqual(["high"]);
  });
});

test("accepting a suggestion through the controller records no correction", async () => {
  const items = [item("eligible", { score: 0.7 }), item("low", { score: 0.3 })];
  const ids = suggestibleIds(items);
  expect(ids).toEqual(["eligible"]);

  const reviewStore: ReviewStore = {
    getPending: async () => items,
    getLatestPendingRunId: async () => "run-1",
    putRun: async () => undefined,
    setCategory: async () => undefined,
    clearRun: async () => undefined,
    getArchive: async () => new Blob(["zip"]),
    close: () => undefined,
  };
  const categories = await openCategoryStore();
  try {
    const controller = createReviewController({
      openReviewStore: async () => reviewStore,
      openCategoryStore: async () => categories,
      now: () => CLOCK,
      uuid: () => "correction-1",
    });

    await controller.load();
    for (const id of ids) {
      const entry = controller.snapshot().items.find((candidate) => candidate.id === id);
      if (entry) {
        controller.setCategory(id, entry.candidate);
      }
    }
    await Bun.sleep(0);

    expect(controller.snapshot().items.map((entry) => entry.category)).toEqual(["nature", null]);
    expect(await categories.corrections()).toEqual([]);
  } finally {
    categories.close();
  }
});
