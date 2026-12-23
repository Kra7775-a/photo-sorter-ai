import type { ArchiveProgress } from "../archive/sort";
import { percentOf } from "./utils";

export type ArchiveEta = {
  progress: ArchiveProgress | null;
  percent: number;
  etaSeconds: number | null;
  start(name: string): void;
  update(progress: ArchiveProgress): void;
  finish(): void;
};

/**
 * Remaining seconds from elapsed time and completed items, rounded to seconds.
 * Null while nothing has finished, when the total is unknown, or at completion.
 */
export function estimateEtaSeconds(elapsedMs: number, done: number, total: number): number | null {
  if (done <= 0 || total <= 0 || done >= total || !Number.isFinite(elapsedMs)) {
    return null;
  }

  const remainingMs = (elapsedMs / done) * (total - done);

  return Number.isFinite(remainingMs) ? Math.max(0, Math.round(remainingMs / 1000)) : null;
}

/** Caption for an estimate: minutes above a minute, seconds below, empty without one. */
export function formatEta(etaSeconds: number | null): string {
  if (etaSeconds === null) {
    return "";
  }

  const seconds = Math.max(0, Math.round(etaSeconds));

  if (seconds < 60) {
    return `about ${seconds} s left`;
  }

  return `about ${Math.round(seconds / 60)} min left`;
}

/** Tracks archive progress and the running-average ETA measured from the sort start. */
export function createArchiveEta(now: () => number): ArchiveEta {
  let startedAt: number | null = null;
  const state: ArchiveEta = {
    progress: null,
    percent: 0,
    etaSeconds: null,
    start(name: string): void {
      startedAt = now();
      state.progress = { done: 0, total: 0, current: name };
      state.percent = 0;
      state.etaSeconds = null;
    },
    update(progress: ArchiveProgress): void {
      state.progress = progress;
      state.percent = percentOf(progress.done, progress.total);
      state.etaSeconds =
        startedAt === null
          ? null
          : estimateEtaSeconds(now() - startedAt, progress.done, progress.total);
    },
    finish(): void {
      startedAt = null;
      state.progress = null;
      state.percent = 0;
      state.etaSeconds = null;
    },
  };

  return state;
}
