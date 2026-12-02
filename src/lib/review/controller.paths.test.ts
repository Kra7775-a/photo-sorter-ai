import "fake-indexeddb/auto";
import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";

import { openCategoryStore } from "../categories/store";
import type { Correction } from "../categories/types";
import { createReviewController, reviewReportCsv } from "./controller";
import { openReviewStore, type ReviewStore } from "./store";
import type { ReviewItem } from "./types";

const ZIP_BYTES = new Uint8Array(readFileSync("tests/fixtures/photos.zip"));

const item = (id: string, candidate = "people", category: string | null = null): ReviewItem => ({
  id,
  runId: "run-1",
  source: `${id}.jpg`,
  archivedName: `review/${id}.jpg`,
  candidate,
  runnerUp: "food",
  score: 0.42,
  margin: 0.1,
  embedding: [1, 0],
  image: new Blob(["image"]),
  category,
  createdAt: 1,
});

async function rejectionMessage(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "";
}

type Overrides = {
  archive?: Blob | null;
  setCategory?: () => Promise<void>;
  clearRun?: () => Promise<void>;
  openError?: boolean;
};

function harness(items: readonly ReviewItem[], overrides: Overrides = {}) {
  const setCategory = mock<ReviewStore["setCategory"]>(
    overrides.setCategory ?? (async () => undefined),
  );
  const clearRun = mock<ReviewStore["clearRun"]>(overrides.clearRun ?? (async () => undefined));
  const reviewStore: ReviewStore = {
    getPending: async () => [...items],
    getLatestPendingRunId: async () => (overrides.openError ? null : "run-1"),
    putRun: async () => undefined,
    setCategory,
    clearRun,
    getArchive: async () =>
      "archive" in overrides ? (overrides.archive ?? null) : new Blob([ZIP_BYTES]),
    close: () => undefined,
  };
  const writer = {
    record: mock(async (_entry: Correction) => undefined),
    addExample: mock(async (_label: string, _id: string) => undefined),
    deleteCorrections: mock(async (_runId: string) => undefined),
    close: () => undefined,
  };
  const controller = createReviewController({
    openReviewStore: async () => {
      if (overrides.openError) {
        throw new Error("database unavailable");
      }
      return reviewStore;
    },
    openCategoryStore: async () => writer,
    now: () => 1,
    uuid: () => "c1",
  });

  return { controller, setCategory, clearRun, writer };
}

describe("review controller error and export paths", () => {
  test("load reports a failed store open", async () => {
    const h = harness([], { openError: true });
    await h.controller.load();
    expect(h.controller.snapshot().error).toBe("database unavailable");
  });

  test("saveOnly persists every decision", async () => {
    const h = harness([item("i1"), item("i2", "food", "nature")]);
    await h.controller.load();
    await h.controller.saveOnly();
    expect(h.setCategory).toHaveBeenCalledTimes(2);
    expect(h.controller.snapshot().busy).toBe(false);
  });

  test("saveOnly reports and rethrows a failed write", async () => {
    const h = harness([item("i1")], {
      setCategory: async () => {
        throw new Error("write failed");
      },
    });
    await h.controller.load();
    expect(await rejectionMessage(h.controller.saveOnly())).toBe("write failed");
    expect(h.controller.snapshot().error).toBe("write failed");
  });

  test("rebuild requires a loaded run and an archive", async () => {
    const h = harness([]);
    expect(await rejectionMessage(h.controller.rebuild())).toBe(
      "The stored archive is no longer available.",
    );

    await h.controller.load();
  });

  test("rebuild reports a missing archive after load", async () => {
    const h = harness([], { archive: null });
    await h.controller.load();
    expect(await rejectionMessage(h.controller.rebuild())).toBe(
      "The stored archive is no longer available.",
    );
  });

  test("rebuild returns a blob and clears busy", async () => {
    const h = harness([item("i1", "people", "food")]);
    await h.controller.load();
    const blob = await h.controller.rebuild();
    expect(blob).toBeInstanceOf(Blob);
    expect(h.controller.snapshot().busy).toBe(false);
  });

  test("rebuild rethrows a failed persistence", async () => {
    const h = harness([item("i1")], {
      setCategory: async () => {
        throw new Error("save failed");
      },
    });
    await h.controller.load();
    expect(await rejectionMessage(h.controller.rebuild())).toBe("save failed");
  });

  test("clear reports a failed run deletion", async () => {
    const h = harness([item("i1")], {
      clearRun: async () => {
        throw new Error("clear failed");
      },
    });
    await h.controller.load();
    expect(await rejectionMessage(h.controller.clear())).toBe("clear failed");
    expect(h.controller.snapshot().error).toBe("clear failed");
  });

  test("subscribe can be removed", async () => {
    const h = harness([]);
    let calls = 0;
    const unsubscribe = h.controller.subscribe(() => {
      calls += 1;
    });
    await h.controller.load();
    expect(calls).toBe(2);
    unsubscribe();
    await h.controller.saveOnly();
    expect(calls).toBe(2);
  });

  test("report CSV marks decided and undecided rows", () => {
    const csv = reviewReportCsv([item("i1", "people", "food"), item("i2")]);
    expect(csv).toContain("archived_name");
    expect(csv).toContain("food");
    expect(csv).toContain("review");
  });
});

describe("local category writer", () => {
  test("adding the same example twice is idempotent", async () => {
    const review = await openReviewStore();
    await review.putRun("run-1", [item("i1")], new Blob(["zip"]));
    review.close();
    const controller = createReviewController({ now: () => 1, uuid: () => "c1" });

    await controller.load();
    controller.setCategory("i1", "food");
    await Bun.sleep(10);
    controller.setCategory("i1", "people");
    await Bun.sleep(10);
    controller.setCategory("i1", "food");
    await Bun.sleep(10);

    const categories = await openCategoryStore();
    try {
      const profiles = await categories.all();
      const profile = profiles.find((entry) => entry.label === "food");
      expect(profile?.exampleIds).toEqual(["i1"]);
    } finally {
      categories.close();
    }
  });
});
