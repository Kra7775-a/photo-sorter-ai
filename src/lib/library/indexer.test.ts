/// <reference lib="dom" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import type { ReportRow } from "../archive/naming";
import type { SortArchiveResult } from "../archive/sort";
import { createIndexedSortWriter } from "./indexer";
import type { IndexedPhoto } from "./types";

const EXIF_IMAGE = new Blob([new Uint8Array(readFileSync("tests/fixtures/exif-photo.jpg"))], {
  type: "image/jpeg",
});

const row = (source: string, status: ReportRow["status"] = "sorted"): ReportRow => ({
  source,
  archivedName: `nature/${source}`,
  category: status === "review" ? "review" : "nature",
  score: 0.8,
  margin: 0.3,
  candidate: "nature",
  runnerUp: "animals",
  status,
  error: "",
});

function writer(records: IndexedPhoto[], rowToEmit: ReportRow) {
  const sort = async (
    _file: File,
    _labels: string[],
    _classify: unknown,
    options: { onResult?: (row: ReportRow, image?: Blob, embedding?: readonly number[]) => void },
  ): Promise<SortArchiveResult> => {
    options.onResult?.(rowToEmit, EXIF_IMAGE, [1, 0]);
    return {
      blob: new Blob(["zip"]),
      fileName: "out.zip",
      report: [rowToEmit],
      counts: { sorted: 1, skipped: 0, errors: 0, review: 0 },
    };
  };

  return createIndexedSortWriter({
    sort: sort as never,
    runId: () => "run-1",
    now: () => 1,
    put: async (batch) => {
      records.push(...batch);
    },
    onArchive: () => undefined,
  });
}

describe("createIndexedSortWriter", () => {
  test("indexes a classified photo with its embedding", async () => {
    const records: IndexedPhoto[] = [];

    await writer(records, row("a.jpg")).sort(
      new File(["zip"], "in.zip"),
      ["nature"],
      async () => ({ ms: 1, scores: [], embedding: [1, 0] }),
      () => undefined,
    );

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ id: "run-1:nature/a.jpg", status: "sorted" });
    expect(records[0]?.embedding).toBeInstanceOf(Int8Array);
    // EXIF fields from the image blob land on the indexed record.
    expect(records[0]?.camera).toBe("TestMake TestModel");
    expect(records[0]?.takenAt).toBe(Date.parse("2023-01-02T03:04:05"));
    expect(records[0]?.width).toBe(64);
    expect(records[0]?.height).toBe(48);
  });

  test("keeps review items with a null category", async () => {
    const records: IndexedPhoto[] = [];

    await writer(records, row("b.jpg", "review")).sort(
      new File(["zip"], "in.zip"),
      ["nature"],
      async () => ({ ms: 1, scores: [], embedding: [0, 1] }),
      () => undefined,
    );

    expect(records[0]).toMatchObject({ category: null, status: "review" });
  });
});
