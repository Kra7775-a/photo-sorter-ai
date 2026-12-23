import { mock } from "bun:test";

import type { ReportRow } from "../archive/naming";
import type { SortArchiveResult } from "../archive/sort";
import type { Score } from "../model/protocol";
import { createSorterController, type SorterDeps, type SorterSnapshot } from "./controller";

export const LABELS = ["people", "food"];
export const SCORES: Score[] = [{ label: "people", score: 0.9 }];
export const EMBEDDING = [1, 0];

export const REPORT: ReportRow[] = [
  { source: "a.jpg", category: "people", score: 0.9, status: "sorted", error: "" },
  { source: "notes.txt", category: "", score: null, status: "skipped", error: "not an image" },
  { source: "broken.jpg", category: "", score: null, status: "error", error: "bad crc" },
];

export function photo(name: string): File {
  return new File([`bytes-${name}`], name, { type: "image/jpeg" });
}

export function archiveResult(): SortArchiveResult {
  const counts = { sorted: 1, skipped: 1, errors: 1 };

  return { blob: new Blob(["zip"]), fileName: "sorted.zip", report: REPORT, counts };
}

export function harness(options: Partial<SorterDeps> = {}) {
  let clock = 1_700_000_000_000;
  let runId = 0;
  let urlId = 0;
  const revoked: string[] = [];
  const snapshots: SorterSnapshot[] = [];
  let sink: ((progress: { loaded: number; total: number }) => void) | null = null;
  const release = mock(async () => undefined);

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
    keepAwake: options.keepAwake ?? (() => ({ release })),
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
    release,
    advance(ms: number): void {
      clock += ms;
    },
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
