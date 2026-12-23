import { downloadZip } from "client-zip";

import type { Counts } from "#shared/counts";

import type { ClassifyResult } from "../model/protocol";
import type { ReviewDraft } from "../review/types";
import { chooseBatchSize, type DeviceHints } from "./batch-size";
import { decideCategory } from "./decision";
import { createDuplicateTracker, DUPLICATES_FOLDER } from "./duplicates";
import {
  archiveOutputName,
  baseName,
  buildReportCsv,
  isImagePath,
  safeFileName,
  safeFolderName,
  uniquePath,
  type ReportRow,
} from "./naming";
import { loadZip } from "./zip-loader";

export type ClassifyImage = (
  image: Blob,
  labels: string[],
  hints?: readonly string[],
) => Promise<ClassifyResult>;

export type ClassifyBatch = (
  images: Blob[],
  labels: string[],
  hints?: readonly string[],
) => Promise<ClassifyResult[]>;

// Vite injects `import.meta.env`; other runtimes (e.g. Bun tests) may not.
const buildEnv = import.meta.env as Record<string, string | undefined> | undefined;

function navigatorHints(): DeviceHints {
  const nav = globalThis.navigator as (Navigator & { deviceMemory?: number }) | undefined;
  return { deviceMemory: nav?.deviceMemory, hardwareConcurrency: nav?.hardwareConcurrency };
}

export const BATCH_SIZE = chooseBatchSize(buildEnv, navigatorHints());

export type ArchiveProgress = {
  done: number;
  total: number;
  current: string;
};

export type SortArchiveOptions = {
  onProgress?: (progress: ArchiveProgress) => void;
  onResult?: (row: ReportRow, image?: Blob, embedding?: readonly number[]) => void;
  onReview?: (item: ReviewDraft) => void;
  hints?: readonly string[];
};

export type SortArchiveResult = {
  blob: Blob;
  fileName: string;
  report: ReportRow[];
  counts: Counts;
};

type OutputEntry = {
  name: string;
  input: Blob | string;
  lastModified?: Date;
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export { createZipLoader, type ZipApi } from "./zip-loader";

/**
 * Reads the input archive one entry at a time, classifies images in batches
 * and streams the result into a new archive. Only the current batch is kept
 * in memory; the output is buffered once by `downloadZip`.
 */
export async function sortArchive(
  file: File,
  labels: readonly string[],
  classify: ClassifyImage,
  options: SortArchiveOptions = {},
  classifyBatch?: ClassifyBatch,
): Promise<SortArchiveResult> {
  if (labels.length === 0) {
    throw new Error("At least one category is required");
  }

  const { BlobReader, BlobWriter, ZipReader } = await loadZip();
  const activeLabels = [...labels];
  const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  const report: ReportRow[] = [];
  const usedPaths = new Set<string>();

  try {
    const entries = await reader.getEntries();
    const files = entries.filter((entry) => !entry.directory);
    const total = files.length;

    options.onProgress?.({ done: 0, total, current: "" });

    type Pending = {
      source: string;
      image: Blob;
      lastModified?: Date;
      // Re-reads this entry from the input ZIP; only used for lazy duplicate hashing.
      readBytes: () => Promise<ArrayBuffer>;
    };
    let done = 0;
    let pending: Pending[] = [];
    const duplicates = createDuplicateTracker();

    function recordError(
      source: string,
      error: string,
      status: "error" | "skipped" = "error",
    ): void {
      const row: ReportRow = {
        source,
        archivedName: "",
        category: "",
        score: null,
        margin: null,
        candidate: "",
        runnerUp: null,
        status,
        error,
      };
      report.push(row);
      options.onResult?.(row);
      done += 1;
      options.onProgress?.({ done, total, current: source });
    }

    async function classifiedEntry(item: Pending, result: ClassifyResult): Promise<OutputEntry> {
      const decision = decideCategory(result.scores);
      const review = decision?.review === true;
      // Review photos never participate: a lookalike must not steal their item.
      // Duplicate detection is best effort; a hash or read error keeps the normal category.
      const duplicate = review
        ? undefined
        : await duplicates.find(result.embedding, item.image).catch(() => undefined);
      const folder = duplicate ? DUPLICATES_FOLDER : (decision?.category ?? safeFolderName(""));
      const outputName = safeFileName(baseName(item.source));
      const name = uniquePath(`${folder}/${outputName}`, usedPaths);
      const row: ReportRow = {
        source: item.source,
        archivedName: name,
        category: review ? "review" : folder,
        score: decision?.score ?? null,
        margin: decision?.margin ?? null,
        candidate: decision?.candidate ?? "",
        runnerUp: decision?.runnerUp ?? null,
        status: review ? "review" : "sorted",
        error: duplicate?.message ?? "",
      };
      report.push(row);
      options.onResult?.(row, item.image, result.embedding);
      done += 1;
      options.onProgress?.({ done, total, current: item.source });
      if (review) {
        options.onReview?.({
          source: item.source,
          archivedName: name,
          candidate: decision.candidate,
          runnerUp: decision.runnerUp,
          score: decision.score,
          margin: decision.margin,
          image: item.image,
          embedding: result.embedding,
        });
      } else {
        duplicates.track(
          { archivedName: name, embedding: result.embedding, readBytes: item.readBytes },
          duplicate,
        );
      }
      return { name, input: item.image, lastModified: item.lastModified };
    }

    async function* flushBatch(): AsyncGenerator<OutputEntry> {
      if (pending.length === 0) {
        return;
      }

      const current = pending;
      pending = [];

      if (classifyBatch === undefined) {
        for (const item of current) {
          try {
            const result = await classify(item.image, activeLabels, options.hints);

            yield await classifiedEntry(item, result);
          } catch (error) {
            recordError(item.source, messageOf(error));
          }
        }
        return;
      }

      let results: ClassifyResult[];

      try {
        results = await classifyBatch(
          current.map((item) => item.image),
          activeLabels,
          options.hints,
        );
      } catch (error) {
        for (const item of current) {
          recordError(item.source, messageOf(error));
        }
        return;
      }
      for (const [index, item] of current.entries()) {
        const result = results.at(index);

        if (result === undefined) {
          recordError(item.source, "missing classification result");
          continue;
        }

        yield await classifiedEntry(item, result);
      }
    }

    async function* outputEntries(): AsyncGenerator<OutputEntry> {
      for (const entry of files) {
        const source = entry.filename;

        if (!isImagePath(source)) {
          yield* flushBatch();
          recordError(source, "not a supported image", "skipped");
          continue;
        }

        let image: Blob;

        try {
          image = await entry.getData(new BlobWriter(), {
            checkCrc32: true,
            useWebWorkers: false,
          });
        } catch (error) {
          yield* flushBatch();
          recordError(source, messageOf(error));
          continue;
        }
        pending.push({
          source,
          image,
          lastModified: entry.lastModDate,
          readBytes: () => entry.arrayBuffer({ checkCrc32: true, useWebWorkers: false }),
        });

        if (pending.length === BATCH_SIZE) {
          yield* flushBatch();
        }
      }

      yield* flushBatch();

      yield {
        name: uniquePath("report.csv", usedPaths),
        input: buildReportCsv(report),
        lastModified: new Date(),
      };
    }

    const response = downloadZip(outputEntries(), { buffersAreUTF8: true });
    const blob = await response.blob();

    const counts = { sorted: 0, skipped: 0, errors: 0, review: 0 };

    for (const row of report) {
      if (row.status === "sorted") {
        counts.sorted += 1;
      } else if (row.status === "skipped") {
        counts.skipped += 1;
      } else if (row.status === "review") {
        counts.review += 1;
      } else {
        counts.errors += 1;
      }
    }

    return {
      blob,
      counts,
      fileName: archiveOutputName(file.name),
      report,
    };
  } finally {
    await reader.close();
  }
}
