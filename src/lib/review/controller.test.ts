import "fake-indexeddb/auto";
import { describe, expect, mock, test } from "bun:test";

import { openCategoryStore } from "../categories/store";
import type { Correction } from "../categories/types";
import { createReviewController } from "./controller";
import { openReviewStore, type ReviewStore } from "./store";
import type { ReviewItem } from "./types";

const CLOCK = 1_700_000_000_000;

const item = (id: string, candidate: string, category: string | null = null): ReviewItem => ({
  id,
  runId: "run-1",
  source: `${id}.jpg`,
  archivedName: `review/${id}.jpg`,
  candidate,
  runnerUp: "documents",
  score: 0.42,
  margin: 0.1,
  embedding: [1, 0],
  image: new Blob(["image"]),
  category,
  createdAt: CLOCK,
});

function harness(items: ReviewItem[]) {
  const setCategory = mock<ReviewStore["setCategory"]>(async () => undefined);
  const clearRun = mock<ReviewStore["clearRun"]>(async () => undefined);
  const reviewStore: ReviewStore = {
    getPending: async () => items,
    getLatestPendingRunId: async () => "run-1",
    putRun: async () => undefined,
    setCategory,
    clearRun,
    getArchive: async () => new Blob(["zip"]),
    close: () => undefined,
  };
  const record = mock(async (_entry: Correction) => undefined);
  const addExample = mock(async (_label: string, _itemId: string) => undefined);
  const deleteCorrections = mock(async (_runId: string) => undefined);
  const updateIndexedCategory = mock<
    (archivedName: string, category: string | null) => Promise<void>
  >(async () => undefined);
  let nextId = 0;
  const controller = createReviewController({
    openReviewStore: async () => reviewStore,
    openCategoryStore: async () => ({
      record,
      addExample,
      deleteCorrections,
      close: () => undefined,
    }),
    updateIndexedCategory,
    now: () => CLOCK,
    uuid: () => `correction-${++nextId}`,
  });

  return {
    controller,
    record,
    addExample,
    deleteCorrections,
    setCategory,
    clearRun,
    updateIndexedCategory,
  };
}

const flush = () => Bun.sleep(0);

describe("review correction capture", () => {
  test("records an effective transition and adds the target example", async () => {
    const h = harness([item("i1", "people")]);

    await h.controller.load();
    h.controller.setCategory("i1", "food");
    await flush();

    expect(h.record).toHaveBeenCalledTimes(1);
    expect(h.record).toHaveBeenCalledWith({
      id: "correction-1",
      runId: "run-1",
      source: "i1.jpg",
      archivedName: "review/i1.jpg",
      from: "people",
      to: "food",
      at: CLOCK,
    });
    expect(h.addExample).toHaveBeenCalledWith("food", "i1");
  });

  test("setCategory updates the indexed record by archived name", async () => {
    const h = harness([item("i1", "people")]);

    await h.controller.load();
    h.controller.setCategory("i1", "food");
    await flush();

    expect(h.updateIndexedCategory).toHaveBeenCalledTimes(1);
    expect(h.updateIndexedCategory).toHaveBeenCalledWith("review/i1.jpg", "food");
  });

  test("setCategory to null clears the indexed category", async () => {
    const h = harness([item("i1", "people", "food")]);

    await h.controller.load();
    h.controller.setCategory("i1", null);
    await flush();

    expect(h.updateIndexedCategory).toHaveBeenCalledWith("review/i1.jpg", null);
  });

  test("a failed index update leaves the decision intact", async () => {
    const h = harness([item("i1", "people")]);
    h.updateIndexedCategory.mockImplementation(async () => {
      throw new Error("index unavailable");
    });

    await h.controller.load();
    h.controller.setCategory("i1", "food");
    await flush();

    expect(h.controller.snapshot().items[0]?.category).toBe("food");
    expect(h.controller.snapshot().error).toBeNull();
  });

  test("a skip to null is never recorded", async () => {
    const h = harness([item("i1", "people", "food")]);

    await h.controller.load();
    h.controller.setCategory("i1", null);
    await flush();

    expect(h.controller.snapshot().items[0]?.category).toBeNull();
    expect(h.record).not.toHaveBeenCalled();
    expect(h.addExample).not.toHaveBeenCalled();
  });

  test("setting the same category is a no-op", async () => {
    const h = harness([item("i1", "people", "food")]);

    await h.controller.load();
    h.controller.setCategory("i1", "food");
    await flush();

    expect(h.record).not.toHaveBeenCalled();
  });

  test("resetting to the candidate records the effective category as from", async () => {
    const h = harness([item("i1", "people", "food")]);

    await h.controller.load();
    h.controller.setCategory("i1", "people");
    await flush();

    expect(h.record).toHaveBeenCalledTimes(1);
    expect(h.record).toHaveBeenCalledWith(expect.objectContaining({ from: "food", to: "people" }));
    expect(h.addExample).toHaveBeenCalledWith("people", "i1");
  });

  test("assigning the candidate to an unresolved item is not a correction", async () => {
    const h = harness([item("i1", "nature")]);

    await h.controller.load();
    h.controller.setCategory("i1", "nature");
    await flush();

    expect(h.record).not.toHaveBeenCalled();
  });

  test("a cluster assignment records one correction per unresolved item", async () => {
    const h = harness([item("i1", "people"), item("i2", "nature"), item("i3", "food", "nature")]);

    await h.controller.load();
    for (const entry of h.controller.snapshot().items) {
      if (entry.category === null) {
        h.controller.setCategory(entry.id, "food");
      }
    }
    await flush();

    expect(h.record).toHaveBeenCalledTimes(2);
    expect(h.record.mock.calls.map(([entry]) => [entry.from, entry.to, entry.source])).toEqual([
      ["people", "food", "i1.jpg"],
      ["nature", "food", "i2.jpg"],
    ]);
    expect(h.addExample.mock.calls).toEqual([
      ["food", "i1"],
      ["food", "i2"],
    ]);
  });

  test("an unknown item id is ignored", async () => {
    const h = harness([]);

    await h.controller.load();
    h.controller.setCategory("missing", "food");
    await flush();

    expect(h.record).not.toHaveBeenCalled();
  });

  test("a failed category write reports an error without undoing the decision", async () => {
    const h = harness([item("i1", "people")]);
    h.record.mockImplementation(async () => {
      throw new Error("storage unavailable");
    });

    await h.controller.load();
    h.controller.setCategory("i1", "food");
    await flush();

    expect(h.controller.snapshot().items[0]?.category).toBe("food");
    expect(h.controller.snapshot().error).toBe("storage unavailable");
  });

  test("clear deletes corrections for the loaded run", async () => {
    const h = harness([item("i1", "people")]);

    await h.controller.load();
    h.controller.setCategory("i1", "food");
    await flush();
    await h.controller.clear();

    expect(h.deleteCorrections).toHaveBeenCalledTimes(1);
    expect(h.deleteCorrections).toHaveBeenCalledWith("run-1");
    expect(h.clearRun).toHaveBeenCalledWith("run-1");
  });
});

describe("review corrections in the local database", () => {
  test("the default writer records a correction, its example and clears it", async () => {
    const review = await openReviewStore();
    await review.putRun("run-1", [item("i1", "people")], new Blob(["zip"]));
    review.close();
    const controller = createReviewController({ now: () => CLOCK, uuid: () => "c1" });

    await controller.load();
    controller.setCategory("i1", "food");
    await Bun.sleep(10);
    expect(controller.snapshot().error).toBeNull();

    const categories = await openCategoryStore();
    try {
      expect(await categories.corrections()).toEqual([
        {
          id: "c1",
          runId: "run-1",
          source: "i1.jpg",
          archivedName: "review/i1.jpg",
          from: "people",
          to: "food",
          at: CLOCK,
        },
      ]);
      const profiles = await categories.all();
      expect(profiles.find((profile) => profile.label === "food")?.exampleIds).toEqual(["i1"]);
    } finally {
      categories.close();
    }

    await controller.clear();

    const after = await openCategoryStore();
    try {
      expect(await after.corrections()).toEqual([]);
    } finally {
      after.close();
    }
  });
});
