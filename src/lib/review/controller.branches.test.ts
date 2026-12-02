import "fake-indexeddb/auto";
import { describe, expect, mock, test } from "bun:test";

import { openCategoryStore } from "../categories/store";
import type { Correction } from "../categories/types";
import { createReviewController, reviewReportCsv } from "./controller";
import { openReviewStore, type ReviewStore } from "./store";
import type { ReviewItem } from "./types";

const LATEST = 9_999_999_999_999;

const item = (id: string, runId = "br-run", candidate = "people"): ReviewItem => ({
  id,
  runId,
  source: `${id}.jpg`,
  archivedName: `review/${id}.jpg`,
  candidate,
  runnerUp: "food",
  score: 0.42,
  margin: 0.1,
  embedding: [1, 0],
  image: new Blob(["image"]),
  category: null,
  createdAt: LATEST,
});

function reviewStore(overrides: Partial<ReviewStore> = {}): ReviewStore {
  return {
    getPending: async () => [item("b1")],
    getLatestPendingRunId: async () => "br-run",
    putRun: async () => undefined,
    setCategory: async () => undefined,
    clearRun: async () => undefined,
    getArchive: async () => new Blob(["zip"]),
    close: () => undefined,
    ...overrides,
  };
}

function writer(overrides: Partial<CorrectionWriter> = {}) {
  return {
    record: mock(async (_entry: Correction) => undefined),
    addExample: mock(async (_label: string, _id: string) => undefined),
    deleteCorrections: mock(async (_runId: string) => undefined),
    close: () => undefined,
    ...overrides,
  };
}

type CorrectionWriter = {
  record(entry: Correction): Promise<void>;
  addExample(label: string, itemId: string): Promise<void>;
  deleteCorrections(runId: string): Promise<void>;
  close(): void;
};

const flush = () => Bun.sleep(10);

describe("review controller initial state", () => {
  test("a fresh controller publishes a complete empty snapshot", () => {
    const controller = createReviewController({ openReviewStore: async () => reviewStore() });

    expect(controller.snapshot()).toEqual({
      items: [],
      total: 0,
      page: 1,
      busy: false,
      error: null,
      archiveReady: false,
    });
  });

  test("a non-Error failure is reported as text", async () => {
    const controller = createReviewController({
      openReviewStore: async () => {
        throw "plain failure";
      },
    });

    await controller.load();
    expect(controller.snapshot().error).toBe("plain failure");
    expect(controller.snapshot().busy).toBe(false);
  });

  test("no pending run gives an empty queue without reading items", async () => {
    const getPending = mock(async (_runId: string) => []);
    const controller = createReviewController({
      openReviewStore: async () =>
        reviewStore({
          getLatestPendingRunId: async () => null,
          getPending,
        }),
    });

    await controller.load();
    const snapshot = controller.snapshot();

    expect(snapshot.items).toEqual([]);
    expect(snapshot.archiveReady).toBe(false);
    expect(getPending).not.toHaveBeenCalled();
  });

  test("snapshots are defensive copies of the item list", async () => {
    const controller = createReviewController({ openReviewStore: async () => reviewStore() });
    await controller.load();

    const copy = controller.snapshot();
    copy.items.push(item("intruder"));

    expect(controller.snapshot().items).toHaveLength(1);
  });
});

describe("review controller write paths", () => {
  test("a failed background persist is reported without undoing the decision", async () => {
    const controller = createReviewController({
      openReviewStore: async () =>
        reviewStore({
          setCategory: async () => {
            throw new Error("set failed");
          },
        }),
      openCategoryStore: async () => writer(),
    });
    await controller.load();

    controller.setCategory("b1", "food");
    await flush();

    expect(controller.snapshot().items[0]?.category).toBe("food");
    expect(controller.snapshot().error).toBe("set failed");
  });

  test("a failed example write is reported without undoing the decision", async () => {
    const categories = writer({
      addExample: async () => {
        throw new Error("example failed");
      },
    });
    const controller = createReviewController({
      openReviewStore: async () => reviewStore(),
      openCategoryStore: async () => categories,
    });
    await controller.load();

    controller.setCategory("b1", "food");
    await flush();

    expect(controller.snapshot().error).toBe("example failed");
    expect(controller.snapshot().items[0]?.category).toBe("food");
  });

  test("clearing with no loaded run does not open a store", async () => {
    const controller = createReviewController({
      openReviewStore: async () => {
        throw new Error("store should not be opened");
      },
    });

    await controller.clear();
    expect(controller.snapshot()).toEqual({
      items: [],
      total: 0,
      page: 1,
      busy: false,
      error: null,
      archiveReady: false,
    });
  });

  test("one store instance serves load, saveOnly and clear", async () => {
    const open = mock(async () => reviewStore());
    const controller = createReviewController({
      openReviewStore: open,
      openCategoryStore: async () => writer(),
    });

    await controller.load();
    await controller.saveOnly();
    await controller.clear();

    expect(open).toHaveBeenCalledTimes(1);
  });

  test("removing one of two subscribers keeps the other", async () => {
    const controller = createReviewController({ openReviewStore: async () => reviewStore() });
    let first = 0;
    let second = 0;
    const stop = controller.subscribe(() => {
      first += 1;
    });
    controller.subscribe(() => {
      second += 1;
    });

    await controller.load();
    stop();
    await controller.saveOnly();

    expect(second).toBeGreaterThan(first);
    expect(first).toBe(2);
  });
});

describe("review report CSV", () => {
  test("uses review status for undecided rows and sorted for decided rows", () => {
    const csv = reviewReportCsv([
      item("b1", "br-run", "people"),
      { ...item("b2"), category: "food" },
    ]);

    expect(csv).toContain("b1.jpg,review/b1.jpg,review,");
    expect(csv).toContain(",review,\r\n");
    expect(csv).toContain("b2.jpg,review/b2.jpg,food,");
    expect(csv).toContain(",sorted,\r\n");
  });
});

describe("local category writer details", () => {
  test("keeps an existing hint and timestamp when adding an example", async () => {
    const review = await openReviewStore();
    await review.putRun("br-hint", [item("b1", "br-hint")], new Blob(["zip"]));
    review.close();
    const categories = await openCategoryStore();
    await categories.put({
      label: "food",
      hint: "plated meals",
      exampleIds: ["older"],
      updatedAt: 7,
    });
    categories.close();
    const controller = createReviewController({ now: () => LATEST, uuid: () => "br-hint-c1" });

    await controller.load();
    controller.setCategory("b1", "food");
    await flush();

    const after = await openCategoryStore();
    const profiles = await after.all();
    after.close();
    const profile = profiles.find((entry) => entry.label === "food");

    expect(profile?.hint).toBe("plated meals");
    expect(profile?.updatedAt).toBe(7);
    expect(profile?.exampleIds).toEqual(["older", "b1"]);
  });

  test("clear removes only the corrections of the loaded run", async () => {
    const review = await openReviewStore();
    await review.putRun("br-clear", [item("b1", "br-clear")], new Blob(["zip"]));
    review.close();
    const categories = await openCategoryStore();
    const correction = (id: string, runId: string): Correction => ({
      id,
      runId,
      source: `${id}.jpg`,
      archivedName: `review/${id}.jpg`,
      from: "people",
      to: "food",
      at: 1,
    });
    await categories.record(correction("c-clear", "br-clear"));
    await categories.record(correction("c-keep", "br-other"));
    categories.close();
    const controller = createReviewController();

    await controller.load();
    await controller.clear();

    const after = await openCategoryStore();
    const remaining = await after.corrections();
    after.close();
    const ids = remaining.map((entry) => entry.id);

    expect(ids).toContain("c-keep");
    expect(ids).not.toContain("c-clear");
  });

  test("injected defaults supply a correction id and timestamp", async () => {
    const review = await openReviewStore();
    await review.putRun("br-defaults", [item("b1", "br-defaults")], new Blob(["zip"]));
    review.close();
    const controller = createReviewController();

    await controller.load();
    controller.setCategory("b1", "food");
    await flush();

    const categories = await openCategoryStore();
    const corrections = await categories.corrections();
    categories.close();
    const correction = corrections.find((entry) => entry.runId === "br-defaults");

    expect(correction?.id).toBeTruthy();
    expect(correction?.at).toBeGreaterThan(0);
  });
});
