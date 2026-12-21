import type { ReportRow } from "../archive/naming";
import {
  BATCH_SIZE,
  type ArchiveProgress,
  type ClassifyBatch,
  type ClassifyImage,
  type sortArchive,
  type SortArchiveResult,
} from "../archive/sort";
import type { ReviewDraft } from "../review/types";
import { readExifTags } from "./exif";
import { quantizeEmbedding } from "./quantize";
import { makeThumbnail } from "./thumbnail";
import type { IndexedPhoto } from "./types";

export type IndexedSortWriterDeps = {
  sort: typeof sortArchive;
  runId(): string;
  now(): number;
  put(records: readonly IndexedPhoto[]): Promise<void>;
  onArchive(blob: Blob): void;
};

export type IndexedSortWriter = {
  sort: (
    file: File,
    labels: string[],
    classify: ClassifyImage,
    onProgress: (progress: ArchiveProgress) => void,
    classifyBatch?: ClassifyBatch,
    onReview?: (item: ReviewDraft) => void,
    hints?: readonly string[],
    onResult?: (row: ReportRow, image?: Blob) => void,
  ) => Promise<SortArchiveResult>;
};

type Pending = {
  runId: string;
  source: string;
  archivedName: string;
  category: string | null;
  status: string;
  score: number;
  embedding: readonly number[];
  image?: Blob;
  createdAt: number;
};

/** Wraps sorting so every classified photo also lands in the local photo index. */
export function createIndexedSortWriter(deps: IndexedSortWriterDeps): IndexedSortWriter {
  let pending: Pending[] = [];

  async function flush(): Promise<void> {
    if (pending.length === 0) {
      return;
    }

    const batch = pending;
    pending = [];

    try {
      const records = await Promise.all(
        batch.map(async (item): Promise<IndexedPhoto> => {
          const thumbnail = item.image === undefined ? undefined : await makeThumbnail(item.image);
          const exif = item.image === undefined ? {} : await readExifTags(item.image);

          return {
            id: `${item.runId}:${item.archivedName}`,
            runId: item.runId,
            source: item.source,
            archivedName: item.archivedName,
            category: item.category,
            status: item.status,
            score: item.score,
            embedding: quantizeEmbedding(item.embedding),
            thumbnail,
            createdAt: item.createdAt,
            ...exif,
          };
        }),
      );

      await deps.put(records);
    } catch {
      // Indexing is best effort: a bad thumbnail or a full store never fails a sort.
    }
  }

  function capture(row: ReportRow, image?: Blob, embedding?: readonly number[]): void {
    const { archivedName } = row;

    if (embedding === undefined || archivedName === undefined || archivedName === "") {
      return;
    }
    if (row.status !== "sorted" && row.status !== "review") {
      return;
    }

    pending.push({
      runId: deps.runId(),
      source: row.source,
      archivedName,
      category: row.status === "review" ? null : row.category,
      status: row.status,
      score: row.score ?? 0,
      embedding,
      image,
      createdAt: deps.now(),
    });

    if (pending.length >= BATCH_SIZE) {
      void flush();
    }
  }

  const sort: IndexedSortWriter["sort"] = async (
    file,
    labels,
    classify,
    onProgress,
    classifyBatch,
    onReview,
    hints,
    onResult,
  ) => {
    const result = await deps.sort(
      file,
      labels,
      classify,
      {
        onProgress,
        onReview,
        hints,
        onResult: (row, image, embedding) => {
          onResult?.(row, image);
          capture(row, image, embedding);
        },
      },
      classifyBatch,
    );

    await flush();
    deps.onArchive(result.blob);
    return result;
  };

  return { sort };
}
