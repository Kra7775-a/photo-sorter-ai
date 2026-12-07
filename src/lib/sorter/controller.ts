import type { Counts } from "#shared/counts";

import type { ReportRow } from "../archive/naming";
import type { ArchiveProgress, ClassifyImage, SortArchiveResult } from "../archive/sort";
import type { ClassifyResult, Score } from "../model/protocol";
import type { ReviewDraft } from "../review/types";
import type { SyncRun } from "../sync/types";
import { createLiveWindow, type ArchiveRow } from "./live-rows";
import { createModelPrefetch } from "./prefetch";
import { messageOf, percentOf } from "./utils";

export type { ArchiveRow };

export type SorterItem = { id: number; ms: number; name: string; scores: Score[]; url: string };

export type ArchiveView = {
  url: string;
  name: string;
  counts: Counts;
  failures: { source: string; error: string }[];
};

export type SorterSnapshot = {
  items: SorterItem[];
  pending: number;
  failure: string | null;
  progress: { loaded: number; total: number } | null;
  percent: number;
  loadingModel: boolean;
  modelReady: boolean;
  preparingModel: boolean;
  archiveProgress: ArchiveProgress | null;
  archivePercent: number;
  archiveRows: ArchiveRow[];
  archiveLiveCounts: Counts;
  archiveResult: ArchiveView | null;
  archiveBusy: boolean;
  busy: boolean;
};

export type SorterDeps = {
  prepare(): Promise<void>;
  classify(file: Blob, labels: string[], hints?: readonly string[]): Promise<ClassifyResult>;
  classifyBatch(
    images: Blob[],
    labels: string[],
    hints?: readonly string[],
  ): Promise<ClassifyResult[]>;
  sortArchive(
    file: File,
    labels: string[],
    classify: ClassifyImage,
    onProgress: (p: ArchiveProgress) => void,
    classifyBatch?: (
      images: Blob[],
      labels: string[],
      hints?: readonly string[],
    ) => Promise<ClassifyResult[]>,
    onReview?: (item: ReviewDraft) => void,
    hints?: readonly string[],
    onResult?: (row: ReportRow, image?: Blob) => void,
  ): Promise<SortArchiveResult>;
  onReview?: (item: ReviewDraft) => void;
  createUrl(blob: Blob): string;
  revokeUrl(url: string): void;
  now(): number;
  uuid(): string;
  onSnapshot(snapshot: SorterSnapshot): void;
  /** The host passes this sink to `createEngine({ onProgress })` for model downloads. */
  setProgressSink?(sink: (progress: { loaded: number; total: number }) => void): void;
};

export type SorterController = {
  /** Deduped model prefetch; readiness is sticky once the model has loaded. */
  prepareModel(): Promise<void>;
  classifyFiles(files: readonly File[], labels: string[]): Promise<void>;
  sortArchiveFile(
    file: File,
    labels: string[],
    runId?: string,
    onReview?: (item: ReviewDraft) => void,
    hints?: readonly string[],
  ): Promise<SyncRun | null>;
  dispose(): void;
};

/**
 * Client-only photo orchestration: all browser/model/archive access is injected,
 * so every state transition can be exercised without a DOM or a worker.
 */
export function createSorterController(deps: SorterDeps): SorterController {
  const items: SorterItem[] = [];
  let pending = 0;
  let failure: string | null = null;
  let progress: { loaded: number; total: number } | null = null;
  let archiveProgress: ArchiveProgress | null = null;
  let archiveResult: ArchiveView | null = null;
  let archiveBusy = false;
  let preparingModel = false;
  let counter = 0;
  let disposed = false;
  const revoke = (url: string): void => deps.revokeUrl(url);
  const live = createLiveWindow(revoke);
  const create = (blob: Blob): string => deps.createUrl(blob);

  function emit(): void {
    if (disposed) {
      return;
    }

    deps.onSnapshot({
      items: [...items],
      pending,
      failure,
      progress,
      percent: percentOf(progress?.loaded, progress?.total),
      loadingModel: pending > 0 && progress !== null && progress.loaded < progress.total,
      modelReady: prefetch.isReady(),
      preparingModel,
      archiveProgress,
      archivePercent: percentOf(archiveProgress?.done, archiveProgress?.total),
      ...live.snapshot(),
      archiveResult,
      archiveBusy,
      busy: archiveBusy || pending > 0,
    });
  }

  deps.setProgressSink?.((next) => {
    if (disposed) {
      return;
    }

    progress = next;
    emit();
  });

  const prefetch = createModelPrefetch(
    () => deps.prepare(),
    () => {
      preparingModel = true;
      emit();
    },
    () => {
      preparingModel = false;
      emit();
    },
  );

  async function classifyFiles(files: readonly File[], labels: string[]): Promise<void> {
    if (files.length === 0) {
      return;
    }

    if (labels.length === 0) {
      failure = "Add at least one category";
      emit();
      return;
    }

    failure = null;
    pending += files.length;

    // Keep one batch on one label set even if the textarea changes mid-way.
    const activeLabels = [...labels];

    emit();

    for (const file of files) {
      try {
        const result = await deps.classify(file, activeLabels);

        if (disposed) {
          continue;
        }

        // A successful classify means the worker already loaded the model.
        prefetch.markReady();
        preparingModel = false;
        counter += 1;
        items.unshift({
          id: counter,
          ms: result.ms,
          name: file.name,
          scores: result.scores,
          url: deps.createUrl(file),
        });
      } catch (error) {
        if (!disposed) {
          failure = `${file.name}: ${messageOf(error)}`;
        }
      } finally {
        pending -= 1;
        emit();
      }
    }
  }

  async function sortArchiveFile(
    file: File,
    labels: string[],
    runId?: string,
    onReview = deps.onReview,
    hints?: readonly string[],
  ): Promise<SyncRun | null> {
    if (archiveBusy) {
      return null;
    }

    if (labels.length === 0) {
      failure = "Add at least one category";
      emit();
      return null;
    }

    failure = null;
    archiveBusy = true;
    archiveProgress = { done: 0, total: 0, current: file.name };
    live.reset();
    const collect = (row: ReportRow, image?: Blob): void => {
      if (!disposed) {
        live.collect(row, image, create);
        emit();
      }
    };

    if (archiveResult !== null) {
      deps.revokeUrl(archiveResult.url);
      archiveResult = null;
    }

    // One archive is processed with the labels it started with.
    const activeLabels = [...labels];

    emit();

    try {
      const result = await deps.sortArchive(
        file,
        activeLabels,
        (image, labels, nextHints) => deps.classify(image, labels, nextHints),
        (next) => {
          archiveProgress = next;
          emit();
        },
        (images, labels, nextHints) => deps.classifyBatch(images, labels, nextHints),
        onReview,
        hints,
        collect,
      );

      if (disposed) {
        return null;
      }

      live.reset();
      archiveResult = {
        counts: result.counts,
        failures: result.report
          .filter((row) => row.status === "error")
          .map((row) => ({ error: row.error, source: row.source })),
        name: result.fileName,
        url: deps.createUrl(result.blob),
      };

      return {
        clientRunId: runId ?? deps.uuid(),
        sourceName: result.fileName,
        createdAt: deps.now(),
        counts: result.counts,
        rows: result.report,
      };
    } catch (error) {
      if (!disposed) {
        failure = `${file.name}: ${messageOf(error)}`;
        emit();
      }
      return null;
    } finally {
      archiveBusy = false;
      archiveProgress = null;
      emit();
    }
  }

  function dispose(): void {
    disposed = true;

    for (const item of items) {
      deps.revokeUrl(item.url);
    }

    if (archiveResult !== null) {
      deps.revokeUrl(archiveResult.url);
    }
    live.reset();
  }

  return { prepareModel: () => prefetch.request(), classifyFiles, sortArchiveFile, dispose };
}
