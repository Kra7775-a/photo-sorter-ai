/// <reference lib="dom" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import type { ReportRow } from "../archive/naming";
import { BATCH_SIZE, type SortArchiveResult } from "../archive/sort";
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

type Emit = (row: ReportRow, image?: Blob, embedding?: readonly number[]) => void;

function harness(
  options: {
    put?: (records: readonly IndexedPhoto[]) => Promise<void>;
    emitRows?: (emit: Emit) => void;
  } = {},
) {
  const records: IndexedPhoto[] = [];
  const puts: number[] = [];
  const archives: Blob[] = [];

  const sort = async (
    _file: File,
    _labels: string[],
    _classify: unknown,
    opts: { onResult?: Emit },
  ): Promise<SortArchiveResult> => {
    if (options.emitRows !== undefined && opts.onResult !== undefined) {
      options.emitRows(opts.onResult);
    } else {
      opts.onResult?.(row("a.jpg"), EXIF_IMAGE, [1, 0]);
    }
    return {
      blob: new Blob(["zip"]),
      fileName: "out.zip",
      report: [],
      counts: { sorted: 1, skipped: 0, errors: 0, review: 0 },
    };
  };

  const writer = createIndexedSortWriter({
    sort: sort as never,
    runId: () => "run-1",
    now: () => 1,
    put: async (batch) => {
      puts.push(batch.length);
      if (options.put) {
        await options.put(batch);
      } else {
        records.push(...batch);
      }
    },
    onArchive: (blob) => archives.push(blob),
  });

  const run = async (): Promise<void> => {
    await writer.sort(
      new File(["zip"], "in.zip"),
      ["nature"],
      async () => ({ ms: 1, scores: [], embedding: [1, 0] }),
      () => undefined,
    );
  };

  return { run, records, puts, archives };
}

describe("createIndexedSortWriter", () => {
  test("indexes a classified photo with its embedding", async () => {
    const h = harness({ emitRows: (emit) => emit(row("a.jpg"), EXIF_IMAGE, [1, 0]) });
    await h.run();

    expect(h.records).toHaveLength(1);
    expect(h.records[0]).toMatchObject({ id: "run-1:nature/a.jpg", status: "sorted" });
    expect(h.records[0]?.embedding).toBeInstanceOf(Int8Array);
    // EXIF fields from the image blob land on the indexed record.
    expect(h.records[0]?.camera).toBe("TestMake TestModel");
    expect(h.records[0]?.takenAt).toBe(Date.parse("2023-01-02T03:04:05"));
    expect(h.records[0]?.width).toBe(64);
    expect(h.records[0]?.height).toBe(48);
  });

  test("keeps review items with a null category", async () => {
    const h = harness({ emitRows: (emit) => emit(row("b.jpg", "review"), EXIF_IMAGE, [0, 1]) });
    await h.run();

    expect(h.records[0]).toMatchObject({ category: null, status: "review" });
  });

  test("ignores rows without a usable archive name, embedding or status", async () => {
    const h = harness({
      emitRows: (emit) => {
        emit({ ...row("no-name.jpg"), archivedName: undefined }, EXIF_IMAGE, [1, 0]);
        emit({ ...row("empty-name.jpg"), archivedName: "" }, EXIF_IMAGE, [1, 0]);
        emit(row("no-embedding.jpg"), EXIF_IMAGE, undefined);
        emit(row("skipped.jpg", "skipped"), EXIF_IMAGE, [1, 0]);
        emit(row("error.jpg", "error"), EXIF_IMAGE, [1, 0]);
      },
    });
    await h.run();

    expect(h.records).toEqual([]);
    expect(h.puts).toEqual([]);
    expect(h.archives).toHaveLength(1);
  });

  test("flushes at BATCH_SIZE and flushes the remainder at the end", async () => {
    const h = harness({
      emitRows: (emit) => {
        for (let index = 0; index < BATCH_SIZE + 2; index += 1) {
          emit(row(`${index}.jpg`), EXIF_IMAGE, [1, 0]);
        }
        expect(h.puts).toEqual([]);
      },
    });
    await h.run();

    expect(h.puts).toEqual([BATCH_SIZE, 2]);
    expect(h.records).toHaveLength(BATCH_SIZE + 2);
  });

  test("indexes rows without an image and swallows a failing put", async () => {
    const h = harness({
      put: async () => {
        throw new Error("quota");
      },
      emitRows: (emit) => emit(row("no-image.jpg"), undefined, [1, 0]),
    });
    await h.run();

    expect(h.puts).toEqual([1]);
    expect(h.archives).toHaveLength(1);
  });

  test("keeps sorting when no thumbnail can be produced", async () => {
    const h = harness({
      emitRows: (emit) => emit(row("bad.jpg"), new Blob(["not an image"]), [1, 0]),
    });
    await h.run();

    expect(h.puts).toEqual([1]);
    expect(h.records[0]?.thumbnail).toBeUndefined();
    expect(h.archives).toHaveLength(1);
  });
});
