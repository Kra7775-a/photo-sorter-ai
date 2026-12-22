import { describe, expect, test } from "bun:test";

import type { ReportRow } from "../archive/naming";
import { CLOCK, harness } from "./controller.test-helpers";

const resultStub = {
  blob: new Blob(["zip"]),
  fileName: "sorted.zip",
  report: [],
  counts: { sorted: 1, skipped: 0, errors: 0 },
};

function reportRow(status: ReportRow["status"], archivedName: string): ReportRow {
  return {
    source: `album/${archivedName || "broken"}.jpg`,
    archivedName,
    category: status === "review" ? "review" : "people",
    score: 0.8,
    margin: null,
    candidate: "people",
    runnerUp: null,
    status,
    error: "",
  };
}

function archive(): File {
  return new File(["zip"], "holiday.zip", { type: "application/zip" });
}

describe("face detection during sorting", () => {
  test("is off by default and makes no face calls", async () => {
    const h = harness();

    await h.app.start();
    h.sortArchive.mockImplementation(async (_file, _labels, _classify, options) => {
      options?.onResult?.(reportRow("sorted", "people/a.jpg"), new Blob(["a"]), [1, 0]);
      return resultStub;
    });

    await h.app.handleArchive(archive());

    expect(h.detectFaces).not.toHaveBeenCalled();
    expect(h.putFaces).not.toHaveBeenCalled();
    expect(h.last().sorter.detectFaces).toBe(false);
  });

  test("restores the stored preference", async () => {
    const h = harness({ storedFaces: true });

    await h.app.start();

    expect(h.last().sorter.detectFaces).toBe(true);
  });

  test("queues each classified image once and writes faces with the run photo id", async () => {
    const h = harness();

    await h.app.start();
    h.app.setDetectFaces(true);

    expect(h.values.get("photo-sorter-detect-faces")).toBe("true");

    h.sortArchive.mockImplementation(async (_file, _labels, _classify, options) => {
      options?.onResult?.(reportRow("sorted", "people/a.jpg"), new Blob(["a"]), [1, 0]);
      options?.onResult?.(reportRow("review", "review/b.jpg"), new Blob(["b"]), [1, 0]);
      options?.onResult?.(reportRow("error", ""), undefined, undefined);
      return resultStub;
    });

    await h.app.handleArchive(archive());

    expect(h.detectFaces).toHaveBeenCalledTimes(2);

    const records = h.putFaces.mock.calls
      .flatMap(([batch]) => batch)
      .sort((left, right) => left.photoId.localeCompare(right.photoId))
      .map(({ photoId, runId, faces, createdAt }) => ({ photoId, runId, faces, createdAt }));

    expect(records).toEqual([
      { photoId: "run-1:people/a.jpg", runId: "run-1", faces: [], createdAt: CLOCK },
      { photoId: "run-1:review/b.jpg", runId: "run-1", faces: [], createdAt: CLOCK },
    ]);
  });

  test("a rejecting detector records one error and still returns the run", async () => {
    const h = harness();

    await h.app.start();
    h.app.setDetectFaces(true);
    h.detectFaces.mockImplementation(async () => {
      throw new Error("boom");
    });
    h.sortArchive.mockImplementation(async (_file, _labels, _classify, options) => {
      options?.onResult?.(reportRow("sorted", "people/a.jpg"), new Blob(["a"]), [1, 0]);
      options?.onResult?.(reportRow("sorted", "people/b.jpg"), new Blob(["b"]), [1, 0]);
      return resultStub;
    });

    await h.app.handleArchive(archive());

    expect(h.last().sorter.faces).toEqual({
      done: 2,
      total: 2,
      skipped: 0,
      error: "Face detection failed: boom",
    });
    expect(h.recordRun).toHaveBeenCalledTimes(1);
  });

  test("turning the switch off stops further face calls", async () => {
    const h = harness();

    await h.app.start();
    h.app.setDetectFaces(true);
    h.app.setDetectFaces(false);

    expect(h.values.get("photo-sorter-detect-faces")).toBe("false");

    h.sortArchive.mockImplementation(async (_file, _labels, _classify, options) => {
      options?.onResult?.(reportRow("sorted", "people/a.jpg"), new Blob(["a"]), [1, 0]);
      return resultStub;
    });

    await h.app.handleArchive(archive());

    expect(h.detectFaces).not.toHaveBeenCalled();
  });
});
