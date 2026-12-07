import { mock } from "bun:test";

import type { ReportRow } from "../archive/naming";
import type { SortArchiveResult } from "../archive/sort";
import type { SorterDeps } from "./controller";

export function liveRows(count: number): Array<{ row: ReportRow; image: Blob }> {
  return Array.from({ length: count }, (_, index) => ({
    row: {
      source: `photo-${index}.jpg`,
      category: "people",
      score: index + 1,
      status: "sorted",
      error: "",
    },
    image: new Blob([`image-${index}`]),
  }));
}

export function mixedStatusRows(): Array<{ row: ReportRow; image?: Blob }> {
  const statuses: ReportRow["status"][] = [
    ...Array.from({ length: 10 }, () => "sorted" as const),
    ...Array.from({ length: 2 }, () => "review" as const),
    ...Array.from({ length: 2 }, () => "skipped" as const),
    "error",
  ];

  return statuses.map((status, index) => {
    const classified = status === "sorted" || status === "review";

    return {
      row: {
        source: `photo-${index}.jpg`,
        category: status === "review" ? "review" : "people",
        score: classified ? 0.5 : null,
        status,
        error: status === "error" ? "bad crc" : "",
      },
      ...(classified ? { image: new Blob([`image-${index}`]) } : {}),
    };
  });
}

export function liveUrls(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `blob:${index + 1}`);
}

export function emittingSort(
  rows: readonly { row: ReportRow; image?: Blob }[],
  finish: () => Promise<SortArchiveResult>,
): SorterDeps["sortArchive"] {
  return mock<SorterDeps["sortArchive"]>(
    async (_file, _labels, _classify, _onProgress, _batch, _review, _hints, onResult) => {
      for (const { row, image } of rows) {
        onResult?.(row, image);
      }
      return finish();
    },
  );
}
