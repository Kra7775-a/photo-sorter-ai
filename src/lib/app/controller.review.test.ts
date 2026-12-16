import { describe, expect, mock, test } from "bun:test";

import type { CategoryStore, Correction } from "../categories/types";
import type { ReviewStore } from "../review/store";
import type { ReviewDraft } from "../review/types";
import type { SyncClient } from "../sync/client";
import type { SyncController } from "../sync/controller";
import type { SyncStore } from "../sync/store";
import { createAppController } from "./controller";
import { type AppControllerDeps, type AppSnapshot, type AuthClientLike } from "./types";

const CLOCK = 1_700_000_000_000;
const ARCHIVE_BLOB = new Blob(["zip"]);
const ARCHIVE = new File(["zip"], "holiday.zip", { type: "application/zip" });
const CORRECTION: Correction = {
  id: "c1",
  runId: "run-1",
  source: "a.jpg",
  archivedName: "review/a.jpg",
  from: "people",
  to: "food",
  at: CLOCK,
};
const INSIGHT = {
  from: "people",
  to: "food",
  count: 1,
  suggestion:
    "food: photos suggested as people were moved here — add a hint describing what belongs here",
};
const DRAFT: ReviewDraft = {
  source: "a.jpg",
  archivedName: "review/a.jpg",
  candidate: "people",
  runnerUp: "food",
  score: 0.42,
  margin: 0.1,
  embedding: [1, 0],
  image: new Blob(["image"]),
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

function harness(
  drafts: readonly ReviewDraft[] = [DRAFT],
  options: { storedPref?: boolean; cookie?: string } = {},
) {
  const putRun = mock<ReviewStore["putRun"]>(async () => undefined);
  const closeReview = mock(() => undefined);
  const reviewStore: ReviewStore = {
    getPending: async () => [],
    getLatestPendingRunId: async () => null,
    putRun,
    setCategory: async () => undefined,
    clearRun: async () => undefined,
    getArchive: async () => null,
    close: closeReview,
  };
  const openReviewStore = mock<AppControllerDeps["openReviewStore"]>(async () => reviewStore);
  const getSession = mock<AuthClientLike["getSession"]>(async () => ({
    data: { user: { email: "user@example.com" } },
  }));
  const authClient: AuthClientLike = {
    getSession,
    signIn: { email: async () => ({}) },
    signUp: { email: async () => ({}) },
    signOut: async () => undefined,
    deleteUser: async () => ({}),
  };
  const syncClient: SyncClient = {
    pushRun: async () => "srv-1",
    pullRuns: async () => [],
    getRun: async (id) => ({
      clientRunId: id,
      sourceName: "",
      createdAt: 0,
      counts: { sorted: 0, skipped: 0, errors: 0 },
      rows: [],
    }),
    deleteRun: async () => undefined,
    deleteRunByClientId: async () => undefined,
    pushSettings: async (settings) => settings,
    pullSettings: async () => null,
  };
  const store: SyncStore = {
    getRuns: async () => [],
    putRuns: async () => undefined,
    deleteRuns: async () => undefined,
    getSettings: async () => null,
    putSettings: async () => undefined,
    getOutbox: async () => [],
    setOutbox: async () => undefined,
    close: () => undefined,
  };
  const recordRun = mock<SyncController["recordRun"]>(async () => undefined);
  const queueAll = mock<SyncController["queueAll"]>(async () => undefined);
  const load = mock<SyncController["load"]>(async () => undefined);
  const sync: SyncController = {
    load,
    recordRun,
    updateSettings: async () => undefined,
    queueAll,
    stop: async () => undefined,
    sync: async () => undefined,
    deleteRun: async () => undefined,
    loadDetails: async () => undefined,
  };
  const createSyncController = mock<AppControllerDeps["createSyncController"]>(() => sync);
  let engineOptions: Parameters<AppControllerDeps["createEngine"]>[0] | null = null;
  const createEngine = mock<AppControllerDeps["createEngine"]>((next) => {
    engineOptions = next;
    return {
      classify: async () => ({ scores: [], ms: 1, embedding: [1, 0] }),
      classifyBatch: async () => [],
      prepare: async () => undefined,
      embedText: async () => [1, 0],
      dispose: () => undefined,
    };
  });
  const sortArchive = mock<AppControllerDeps["sortArchive"]>(
    async (_file, _labels, _classify, options) => {
      for (const draft of drafts) {
        options?.onReview?.(draft);
      }
      return {
        blob: ARCHIVE_BLOB,
        fileName: "sorted.zip",
        report: [],
        counts: { sorted: 1, skipped: 0, errors: 0 },
      };
    },
  );
  const corrections = mock<CategoryStore["corrections"]>(async () => []);
  const snapshots: AppSnapshot[] = [];
  const app = createAppController({
    authClient,
    syncClient,
    createEngine,
    sortArchive,
    allIndexedPhotos: async () => [],
    createUrl: (blob) => `blob:${blob.size}`,
    revokeUrl: () => undefined,
    now: () => CLOCK,
    uuid: () => "run-1",
    storage: {
      getItem: () => (options.storedPref === true ? "true" : null),
      setItem: () => undefined,
    },
    cookie: () => options.cookie ?? "",
    openStore: async () => store,
    openReviewStore,
    openCategoryStore: async () =>
      ({ all: async () => [], corrections, close: () => undefined }) as unknown as Awaited<
        ReturnType<AppControllerDeps["openCategoryStore"]>
      >,
    createSyncController,
    onSnapshot: (snapshot) => {
      snapshots.push(snapshot);
    },
  });

  return {
    app,
    putRun,
    closeReview,
    openReviewStore,
    recordRun,
    sortArchive,
    getSession,
    queueAll,
    corrections,
    syncLoad: load,
    emitEngineProgress: (next: { loaded: number; total: number }) =>
      engineOptions?.onProgress?.(next),
    last(): AppSnapshot {
      const last = snapshots.at(-1);
      if (last === undefined) {
        throw new Error("No snapshot emitted");
      }
      return last;
    },
  };
}

describe("app controller start cancellation", () => {
  test("stops while sync.load is pending and never reads the session", async () => {
    const h = harness();
    const gate = deferred<void>();

    h.syncLoad.mockImplementation(() => gate.promise);
    const work = h.app.start();
    h.app.stop();
    gate.resolve();
    await work;

    expect(h.getSession).not.toHaveBeenCalled();
  });

  test("stops while the session lookup is pending and never starts sync", async () => {
    const h = harness([], { storedPref: true, cookie: "photo-sorter-session=1" });
    const gate = deferred<Awaited<ReturnType<AuthClientLike["getSession"]>>>();

    h.getSession.mockImplementation(() => gate.promise);
    const work = h.app.start();
    h.app.stop();
    gate.resolve({ data: { user: { email: "user@example.com" } } });
    await work;

    expect(h.queueAll).not.toHaveBeenCalled();
  });
});

describe("app controller model progress", () => {
  test("forwards engine progress into the sorter snapshot", async () => {
    const h = harness();

    await h.app.start();
    h.emitEngineProgress({ loaded: 3, total: 10 });

    expect(h.last().sorter.progress).toEqual({ loaded: 3, total: 10 });
  });
});

describe("app controller review capture", () => {
  test("a successful sort persists drafts with the generated runId and archive", async () => {
    const h = harness();

    await h.app.start();
    await h.app.handleArchive(ARCHIVE);

    expect(h.openReviewStore).toHaveBeenCalledTimes(1);
    expect(h.putRun).toHaveBeenCalledTimes(1);
    expect(h.putRun).toHaveBeenCalledWith(
      "run-1",
      [{ ...DRAFT, id: "run-1-0", runId: "run-1", category: null, createdAt: CLOCK }],
      ARCHIVE_BLOB,
    );
    expect(h.last().reviewPending).toBe(1);
  });

  test("no drafts leaves reviewPending at zero", async () => {
    const h = harness([]);

    await h.app.start();
    expect(h.last().reviewPending).toBe(0);

    await h.app.handleArchive(ARCHIVE);

    expect(h.putRun).toHaveBeenCalledWith("run-1", [], ARCHIVE_BLOB);
    expect(h.last().reviewPending).toBe(0);
  });

  test("a failed sort discards the buffer", async () => {
    const h = harness();

    await h.app.start();
    h.sortArchive.mockImplementation(async () => {
      throw new Error("corrupt zip");
    });
    await h.app.handleArchive(ARCHIVE);

    expect(h.putRun).not.toHaveBeenCalled();
    expect(h.last().reviewPending).toBe(0);
  });

  test("a failed recordRun discards the buffer", async () => {
    const h = harness();

    await h.app.start();
    h.recordRun.mockImplementation(async () => {
      throw new Error("storage full");
    });
    await h.app.handleArchive(ARCHIVE);

    expect(h.putRun).not.toHaveBeenCalled();
    expect(h.last().reviewPending).toBe(0);
  });

  test("dispose closes the review store", async () => {
    const h = harness();

    await h.app.start();
    h.app.dispose();

    expect(h.closeReview).toHaveBeenCalledTimes(1);
  });
});

describe("app controller correction insights", () => {
  test("start loads correction insights into the snapshot", async () => {
    const h = harness();
    h.corrections.mockImplementation(async () => [CORRECTION]);

    await h.app.start();

    expect(h.last().insights).toEqual([INSIGHT]);
  });

  test("refreshInsights reloads after a review correction", async () => {
    const h = harness();

    await h.app.start();
    expect(h.last().insights).toEqual([]);
    h.corrections.mockImplementation(async () => [CORRECTION]);

    await h.app.refreshInsights();

    expect(h.last().insights).toEqual([INSIGHT]);
  });

  test("a failed insights read keeps the previous summary", async () => {
    const h = harness();
    h.corrections.mockImplementation(async () => [CORRECTION]);
    await h.app.start();
    h.corrections.mockImplementation(async () => {
      throw new Error("database unavailable");
    });

    await h.app.refreshInsights();

    expect(h.last().insights).toEqual([INSIGHT]);
  });
});
