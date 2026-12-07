import { describe, expect, mock, test } from "bun:test";

import type { ReportRow } from "../archive/naming";
import type { ArchiveProgress, SortArchiveResult } from "../archive/sort";
import type { ClassifyResult, Score } from "../model/protocol";
import type { ReviewDraft } from "../review/types";
import type { SyncRun } from "../sync/types";
import { createSorterController, type SorterDeps, type SorterSnapshot } from "./controller";
import { emittingSort, liveRows, liveUrls, mixedStatusRows } from "./live-rows-fixture";

const LABELS = ["people", "food"];
const SCORES: Score[] = [{ label: "people", score: 0.9 }];
const EMBEDDING = [1, 0];

const REPORT: ReportRow[] = [
  { source: "a.jpg", category: "people", score: 0.9, status: "sorted", error: "" },
  { source: "notes.txt", category: "", score: null, status: "skipped", error: "not an image" },
  { source: "broken.jpg", category: "", score: null, status: "error", error: "bad crc" },
];

function photo(name: string): File {
  return new File([`bytes-${name}`], name, { type: "image/jpeg" });
}

function archiveResult(): SortArchiveResult {
  return {
    blob: new Blob(["zip"]),
    fileName: "sorted.zip",
    report: REPORT,
    counts: { sorted: 1, skipped: 1, errors: 1 },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

function harness(options: Partial<SorterDeps> = {}) {
  const clock = 1_700_000_000_000;
  let runId = 0;
  let urlId = 0;
  const revoked: string[] = [];
  const snapshots: SorterSnapshot[] = [];
  let sink: ((progress: { loaded: number; total: number }) => void) | null = null;

  const prepare = mock<SorterDeps["prepare"]>(options.prepare ?? (async () => undefined));
  const classify = mock<SorterDeps["classify"]>(
    options.classify ?? (async () => ({ scores: SCORES, ms: 12, embedding: EMBEDDING })),
  );
  const sortArchive = mock<SorterDeps["sortArchive"]>(
    options.sortArchive ?? (async () => archiveResult()),
  );
  const classifyBatch = mock<SorterDeps["classifyBatch"]>(
    options.classifyBatch ?? (async () => []),
  );
  const createUrl = (_blob: Blob): string => `blob:${++urlId}`;

  const controller = createSorterController({
    prepare,
    classify,
    classifyBatch,
    sortArchive,
    createUrl,
    revokeUrl: (url) => {
      revoked.push(url);
    },
    now: () => clock,
    uuid: () => `run-${++runId}`,
    onSnapshot: (snapshot) => {
      snapshots.push(snapshot);
    },
    setProgressSink: (next) => {
      sink = next;
    },
    onReview: options.onReview,
  });

  return {
    controller,
    prepare,
    classify,
    classifyBatch,
    sortArchive,
    createUrl,
    snapshots,
    revoked,
    last(): SorterSnapshot {
      const last = snapshots.at(-1);

      if (last === undefined) {
        throw new Error("No snapshot emitted");
      }
      return last;
    },
    modelProgress(loaded: number, total: number): void {
      if (sink === null) {
        throw new Error("No progress sink registered");
      }
      sink({ loaded, total });
    },
  };
}

describe("createSorterController", () => {
  test("classifyFiles unshifts items and moves pending from increment to decrement", async () => {
    const gate = deferred<ClassifyResult>();
    const classify = mock<SorterDeps["classify"]>(async () => gate.promise);
    const h = harness({ classify });
    const first = photo("first.jpg");
    const second = photo("second.jpg");

    const work = h.controller.classifyFiles([first, second], LABELS);

    expect(h.last().pending).toBe(2);
    expect(h.last().busy).toBe(true);
    expect(h.last().items).toEqual([]);

    gate.resolve({ scores: SCORES, ms: 12, embedding: EMBEDDING });
    await work;

    expect(classify).toHaveBeenCalledTimes(2);
    expect(classify).toHaveBeenNthCalledWith(1, first, LABELS);
    expect(classify).toHaveBeenNthCalledWith(2, second, LABELS);
    expect(h.snapshots.map((snapshot) => snapshot.pending)).toEqual([2, 1, 0]);
    expect(h.last().pending).toBe(0);
    expect(h.last().busy).toBe(false);
    expect(h.last().items.map((item) => [item.name, item.id, item.ms, item.scores])).toEqual([
      ["second.jpg", 2, 12, SCORES],
      ["first.jpg", 1, 12, SCORES],
    ]);
    expect(h.last().items.map((item) => item.url)).toEqual(["blob:2", "blob:1"]);
  });

  test("classifyFiles reports a failure with the file name and keeps going", async () => {
    const classify = mock<SorterDeps["classify"]>(async (file) => {
      if (file instanceof File && file.name === "bad.jpg") {
        throw new Error("model exploded");
      }
      return { scores: SCORES, ms: 7, embedding: EMBEDDING };
    });
    const h = harness({ classify });

    await h.controller.classifyFiles([photo("ok.jpg"), photo("bad.jpg")], LABELS);

    expect(h.last().failure).toBe("bad.jpg: model exploded");
    expect(h.last().items.map((item) => item.name)).toEqual(["ok.jpg"]);
    expect(h.last().pending).toBe(0);
  });

  test("empty labels are rejected before any classify call", async () => {
    const h = harness();

    await h.controller.classifyFiles([photo("a.jpg")], []);

    expect(h.last().failure).toBe("Add at least one category");
    expect(h.classify).not.toHaveBeenCalled();
    expect(h.last().pending).toBe(0);
  });

  test("empty file list is a no-op", async () => {
    const h = harness();

    await h.controller.classifyFiles([], LABELS);

    expect(h.snapshots).toEqual([]);
    expect(h.classify).not.toHaveBeenCalled();
  });

  test("model progress yields a clamped percent and drives loadingModel while pending", async () => {
    const gate = deferred<ClassifyResult>();
    const h = harness({ classify: mock<SorterDeps["classify"]>(async () => gate.promise) });

    h.modelProgress(25, 100);
    expect(h.last().progress).toEqual({ loaded: 25, total: 100 });
    expect(h.last().percent).toBe(25);
    expect(h.last().loadingModel).toBe(false);

    const work = h.controller.classifyFiles([photo("a.jpg")], LABELS);

    expect(h.last().loadingModel).toBe(true);

    h.modelProgress(200, 100);
    expect(h.last().percent).toBe(100);
    expect(h.last().loadingModel).toBe(false);

    h.modelProgress(0, 0);
    expect(h.last().percent).toBe(0);

    gate.resolve({ scores: SCORES, ms: 5, embedding: EMBEDDING });
    await work;

    expect(h.last().loadingModel).toBe(false);
  });

  test("prepareModel dedupes concurrent calls and moves preparing to ready", async () => {
    const gate = deferred<void>();
    const h = harness({ prepare: mock<SorterDeps["prepare"]>(() => gate.promise) });

    const first = h.controller.prepareModel();
    const second = h.controller.prepareModel();

    expect(second).toBe(first);
    expect(h.prepare).toHaveBeenCalledTimes(1);
    expect(h.last().preparingModel).toBe(true);
    expect(h.last().modelReady).toBe(false);
    expect(h.last().loadingModel).toBe(false);

    gate.resolve();
    await first;

    expect(h.last().preparingModel).toBe(false);
    expect(h.last().modelReady).toBe(true);

    await h.controller.prepareModel();
    expect(h.prepare).toHaveBeenCalledTimes(1);
  });

  test("a failed prepare clears preparing without setting ready and can be retried", async () => {
    const h = harness({
      prepare: mock<SorterDeps["prepare"]>(async () => {
        throw new Error("offline");
      }),
    });

    let message = "";
    try {
      await h.controller.prepareModel();
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toBe("offline");
    expect(h.last().preparingModel).toBe(false);
    expect(h.last().modelReady).toBe(false);

    h.prepare.mockImplementation(async () => undefined);
    await h.controller.prepareModel();

    expect(h.prepare).toHaveBeenCalledTimes(2);
    expect(h.last().preparingModel).toBe(false);
    expect(h.last().modelReady).toBe(true);
  });

  test("a successful classify marks the model ready", async () => {
    const h = harness();

    await h.controller.classifyFiles([photo("a.jpg")], LABELS);

    expect(h.last().modelReady).toBe(true);
    expect(h.last().preparingModel).toBe(false);
    expect(h.last().loadingModel).toBe(false);
  });

  test("model status after dispose is ignored", async () => {
    const h = harness();
    h.modelProgress(10, 100);

    h.controller.dispose();
    await h.controller.prepareModel();

    expect(h.snapshots).toHaveLength(1);
    expect(h.last().modelReady).toBe(false);
    expect(h.last().preparingModel).toBe(false);
  });

  test("sortArchiveFile returns a SyncRun and exposes the archive view", async () => {
    const progress: ArchiveProgress[] = [
      { done: 0, total: 3, current: "" },
      { done: 3, total: 3, current: "a.jpg" },
    ];
    const sortArchive = mock<SorterDeps["sortArchive"]>(
      async (_file, _labels, _classify, onProgress) => {
        progress.forEach(onProgress);
        return archiveResult();
      },
    );
    const h = harness({ sortArchive });
    const file = photo("holiday.zip");

    const run = await h.controller.sortArchiveFile(file, LABELS);

    expect(run).toEqual({
      clientRunId: "run-1",
      sourceName: "sorted.zip",
      createdAt: 1_700_000_000_000,
      counts: { sorted: 1, skipped: 1, errors: 1 },
      rows: REPORT,
    } satisfies SyncRun);
    expect(h.sortArchive).toHaveBeenCalledTimes(1);
    expect(h.sortArchive.mock.calls[0][0]).toBe(file);
    expect(h.sortArchive.mock.calls[0][1]).toEqual(LABELS);
    expect(h.sortArchive.mock.calls[0][4]).toBeDefined();

    const batch = [photo("batch-1.jpg"), photo("batch-2.jpg")];

    await h.sortArchive.mock.calls[0][4]?.(batch, LABELS);
    expect(h.classifyBatch).toHaveBeenCalledWith(batch, LABELS, undefined);

    const nested = photo("nested.jpg");

    await h.sortArchive.mock.calls[0][2](nested, LABELS);
    expect(h.classify).toHaveBeenCalledWith(nested, LABELS, undefined);
    expect(h.last().archiveResult).toEqual({
      name: "sorted.zip",
      url: "blob:1",
      counts: { sorted: 1, skipped: 1, errors: 1 },
      failures: [{ source: "broken.jpg", error: "bad crc" }],
    });
    expect(h.snapshots.map((snapshot) => snapshot.archiveProgress)).toEqual([
      { done: 0, total: 0, current: "holiday.zip" },
      ...progress,
      null,
    ]);
    expect(h.snapshots.map((snapshot) => snapshot.archivePercent)).toEqual([0, 0, 100, 0]);
    expect(h.snapshots.map((snapshot) => snapshot.archiveBusy)).toEqual([true, true, true, false]);
    expect(h.snapshots.map((snapshot) => snapshot.busy)).toEqual([true, true, true, false]);
    expect(h.last().archiveBusy).toBe(false);
    expect(h.last().archiveProgress).toBeNull();
  });

  test("sortArchiveFile forwards onReview into sortArchive", async () => {
    const onReview = mock<NonNullable<SorterDeps["onReview"]>>(() => undefined);
    const h = harness({ onReview });

    await h.controller.sortArchiveFile(photo("holiday.zip"), LABELS);

    expect(h.sortArchive.mock.calls[0][5]).toBe(onReview);
  });

  test("sortArchiveFile uses a supplied runId in the returned SyncRun", async () => {
    const h = harness();

    const run = await h.controller.sortArchiveFile(photo("holiday.zip"), LABELS, "supplied-run");

    expect(run?.clientRunId).toBe("supplied-run");
  });

  test("sortArchiveFile sets failure and returns null when the archive fails", async () => {
    const sortArchive = mock<SorterDeps["sortArchive"]>(async () => {
      throw new Error("corrupt zip");
    });
    const h = harness({ sortArchive });

    const run = await h.controller.sortArchiveFile(photo("broken.zip"), LABELS);

    expect(run).toBeNull();
    expect(h.last().failure).toBe("broken.zip: corrupt zip");
    expect(h.last().archiveResult).toBeNull();
    expect(h.last().archiveBusy).toBe(false);
    expect(h.last().archiveProgress).toBeNull();
  });

  test("empty labels reject the archive before any sort call", async () => {
    const h = harness();

    const run = await h.controller.sortArchiveFile(photo("holiday.zip"), []);

    expect(run).toBeNull();
    expect(h.last().failure).toBe("Add at least one category");
    expect(h.sortArchive).not.toHaveBeenCalled();
  });

  test("a second archive revokes the previous archive URL", async () => {
    const h = harness();

    await h.controller.sortArchiveFile(photo("first.zip"), LABELS);
    expect(h.last().archiveResult?.url).toBe("blob:1");

    await h.controller.sortArchiveFile(photo("second.zip"), LABELS);

    expect(h.revoked).toEqual(["blob:1"]);
    expect(h.last().archiveResult?.url).toBe("blob:2");
  });

  test("dispose revokes every item URL and the last archive URL", async () => {
    const h = harness();

    await h.controller.classifyFiles([photo("a.jpg"), photo("b.jpg")], LABELS);
    await h.controller.sortArchiveFile(photo("holiday.zip"), LABELS);

    h.controller.dispose();

    expect([...h.revoked].sort()).toEqual(["blob:1", "blob:2", "blob:3"]);
  });

  test("labels are snapshotted at the start of each batch", async () => {
    const classifyGate = deferred<ClassifyResult>();
    const sortGate = deferred<SortArchiveResult>();
    const classify = mock<SorterDeps["classify"]>(async () => classifyGate.promise);
    const sortArchive = mock<SorterDeps["sortArchive"]>(async () => sortGate.promise);
    const h = harness({ classify, sortArchive });
    const labels = [...LABELS];

    const classifying = h.controller.classifyFiles([photo("a.jpg")], labels);
    labels.push("screenshots");

    classifyGate.resolve({ scores: SCORES, ms: 1, embedding: EMBEDDING });
    await classifying;

    expect(classify.mock.calls[0][1]).toEqual(LABELS);

    const archiving = h.controller.sortArchiveFile(photo("holiday.zip"), labels);
    labels.push("transport");

    sortGate.resolve(archiveResult());
    await archiving;

    expect(h.sortArchive.mock.calls[0][1]).toEqual(["people", "food", "screenshots"]);
  });

  test("an archive already running cannot be started twice", async () => {
    const gate = deferred<SortArchiveResult>();
    const h = harness({
      sortArchive: mock<SorterDeps["sortArchive"]>(async () => gate.promise),
    });

    const first = h.controller.sortArchiveFile(photo("first.zip"), LABELS);
    const second = await h.controller.sortArchiveFile(photo("second.zip"), LABELS);

    expect(second).toBeNull();
    expect(h.sortArchive).toHaveBeenCalledTimes(1);

    gate.resolve(archiveResult());
    await first;
  });

  test("work completing after dispose does not add items or emits", async () => {
    const gate = deferred<ClassifyResult>();
    const h = harness({ classify: mock<SorterDeps["classify"]>(async () => gate.promise) });
    const work = h.controller.classifyFiles([photo("a.jpg")], LABELS);
    const emitted = h.snapshots.length;

    h.controller.dispose();
    gate.resolve({ scores: SCORES, ms: 1, embedding: EMBEDDING });
    await work;

    expect(h.last().items).toEqual([]);
    expect(h.revoked).toEqual([]);
    expect(h.snapshots).toHaveLength(emitted);
  });

  test("model progress after dispose is ignored", () => {
    const h = harness();

    h.modelProgress(10, 100);
    const emitted = h.snapshots.length;

    h.controller.dispose();
    h.modelProgress(90, 100);

    expect(h.snapshots).toHaveLength(emitted);
    expect(h.last().percent).toBe(10);
  });

  test("an archive finishing after dispose creates no object URL", async () => {
    const gate = deferred<SortArchiveResult>();
    const h = harness({
      sortArchive: mock<SorterDeps["sortArchive"]>(async () => gate.promise),
    });
    const work = h.controller.sortArchiveFile(photo("holiday.zip"), LABELS);

    h.controller.dispose();
    gate.resolve(archiveResult());

    expect(await work).toBeNull();
    expect(h.revoked).toEqual([]);
    expect(h.last().archiveResult).toBeNull();
  });

  test("the live window keeps the last 12 rows and revokes dropped thumbnails", async () => {
    const gate = deferred<SortArchiveResult>();
    const emitted = liveRows(15);
    const h = harness({ sortArchive: emittingSort(emitted, () => gate.promise) });

    const work = h.controller.sortArchiveFile(photo("holiday.zip"), LABELS);

    const rows = h.last().archiveRows;
    expect(rows.map((row) => row.source)).toEqual(emitted.slice(3).map(({ row }) => row.source));
    expect(rows.map((row) => row.url)).toEqual(liveUrls(15).slice(3));
    expect(rows[0]).toMatchObject({
      source: "photo-3.jpg",
      category: "people",
      status: "sorted",
      score: 4,
    });
    expect(h.revoked).toEqual(liveUrls(3));

    gate.resolve(archiveResult());
    await work;
  });

  test("a second sort revokes the remaining thumbnails from the first run", async () => {
    const emitted = liveRows(15);
    const failing = mock<SorterDeps["sortArchive"]>(
      async (_file, _labels, _classify, _onProgress, _batch, _review, _hints, onResult) => {
        for (const { row, image } of emitted) {
          onResult?.(row, image);
        }
        throw new Error("corrupt zip");
      },
    );
    const h = harness({ sortArchive: failing });

    await h.controller.sortArchiveFile(photo("first.zip"), LABELS);
    expect(h.last().archiveRows).toHaveLength(12);
    expect(h.revoked).toEqual(liveUrls(3));

    h.sortArchive.mockImplementation(async () => archiveResult());
    const second = h.controller.sortArchiveFile(photo("second.zip"), LABELS);
    expect(h.last().archiveLiveCounts).toEqual({ sorted: 0, skipped: 0, errors: 0, review: 0 });
    await second;

    expect(h.revoked).toEqual(liveUrls(15));
    expect(h.last().archiveRows).toEqual([]);
    expect(h.last().archiveResult?.url).toBe("blob:16");
  });

  test("live counts cover the whole archive while the window keeps 12 rows", async () => {
    const gate = deferred<SortArchiveResult>();
    const h = harness({ sortArchive: emittingSort(mixedStatusRows(), () => gate.promise) });
    const work = h.controller.sortArchiveFile(photo("holiday.zip"), LABELS);

    expect(h.last().archiveRows).toHaveLength(12);
    expect(h.last().archiveLiveCounts).toEqual({ sorted: 10, review: 2, skipped: 2, errors: 1 });

    gate.resolve(archiveResult());
    await work;

    expect(h.last().archiveLiveCounts).toEqual({ sorted: 0, review: 0, skipped: 0, errors: 0 });
  });

  test("publishing the result clears and revokes every live thumbnail", async () => {
    const gate = deferred<SortArchiveResult>();
    const h = harness({ sortArchive: emittingSort(liveRows(15), () => gate.promise) });
    const work = h.controller.sortArchiveFile(photo("holiday.zip"), LABELS);

    expect(h.last().archiveRows).toHaveLength(12);

    gate.resolve(archiveResult());
    await work;

    expect(h.last().archiveRows).toEqual([]);
    expect(h.revoked).toEqual(liveUrls(15));
    expect(h.last().archiveResult?.url).toBe("blob:16");
  });

  test("dispose revokes every live thumbnail", async () => {
    const gate = deferred<SortArchiveResult>();
    const h = harness({ sortArchive: emittingSort(liveRows(15), () => gate.promise) });
    const work = h.controller.sortArchiveFile(photo("holiday.zip"), LABELS);

    expect(h.last().archiveRows).toHaveLength(12);

    h.controller.dispose();
    gate.resolve(archiveResult());
    await work;

    expect(h.revoked).toEqual(liveUrls(15));
  });

  test("review thumbnails keep their own object URLs", async () => {
    const emitted = liveRows(15);
    const onReview = mock<NonNullable<SorterDeps["onReview"]>>(() => undefined);
    const draft: ReviewDraft = {
      source: "review.jpg",
      archivedName: "review/review.jpg",
      candidate: "people",
      runnerUp: null,
      score: 0.4,
      margin: 0.1,
      embedding: [1, 0],
      image: new Blob(["review"]),
    };
    const sortArchive = mock<SorterDeps["sortArchive"]>(
      async (_file, _labels, _classify, _onProgress, _batch, review, _hints, onResult) => {
        for (const { row, image } of emitted) {
          onResult?.(row, image);
          review?.(draft);
        }
        return archiveResult();
      },
    );
    const h = harness({ sortArchive, onReview });

    await h.controller.sortArchiveFile(photo("holiday.zip"), LABELS, undefined, onReview);
    const reviewUrl = h.createUrl(draft.image);

    expect(onReview).toHaveBeenCalledTimes(15);
    expect(h.revoked).toEqual(liveUrls(15));
    expect(h.revoked).not.toContain(reviewUrl);
  });
});
