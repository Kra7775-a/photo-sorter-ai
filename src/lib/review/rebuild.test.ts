import { describe, expect, test } from "bun:test";

import { BlobReader, BlobWriter, ZipReader } from "@zip.js/zip.js";
import { downloadZip } from "client-zip";

import { buildReportCsv, parseReportCsv, type ReportRow } from "../archive/naming";
import { reviewArchive } from "./rebuild";
import type { ReviewItem } from "./types";

const REPORT_HEADER = "source,archived_name,category,score,margin,candidate,runner_up,status,error";
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG_BYTES = new TextEncoder().encode("jpeg-data");
const UNCERTAIN_BYTES = new TextEncoder().encode("uncertain-image");

async function readZip(blob: Blob): Promise<Map<string, Blob>> {
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });

  try {
    const entries = await reader.getEntries();
    const contents = new Map<string, Blob>();

    for (const entry of entries) {
      if (!entry.directory) {
        contents.set(
          entry.filename,
          await entry.getData(new BlobWriter(), { useWebWorkers: false }),
        );
      }
    }

    return contents;
  } finally {
    await reader.close();
  }
}

/** `Blob.text()` strips the UTF-8 BOM, so decode raw bytes to inspect it. */
async function reportCsv(contents: Map<string, Blob>): Promise<string> {
  const report = contents.get("report.csv");

  if (!report) {
    throw new Error("report.csv not found");
  }

  const bytes = new Uint8Array(await report.arrayBuffer());

  expect(bytes.slice(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]));

  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
}

function reviewItem(
  overrides: Partial<ReviewItem> & Pick<ReviewItem, "archivedName" | "category" | "image">,
): ReviewItem {
  return {
    id: `item-${overrides.archivedName}`,
    runId: "run-1",
    source: overrides.archivedName.replace(/^review\//, ""),
    candidate: "buildings",
    runnerUp: "graphics",
    score: 0.55,
    margin: 0.02,
    embedding: [1, 0],
    createdAt: 1,
    ...overrides,
  };
}

async function fixture(
  rows: ReportRow[],
  entries: Array<{ name: string; data: Blob | string }>,
): Promise<Blob> {
  const response = downloadZip(
    [
      ...entries.map((entry) => ({ name: entry.name, input: entry.data })),
      { name: "report.csv", input: buildReportCsv(rows) },
    ],
    { buffersAreUTF8: true },
  );

  return response.blob();
}

describe("reviewArchive", () => {
  test("moves assigned review files, keeps unassigned ones and rewrites the report", async () => {
    const pie = new Blob([PNG_BYTES], { type: "image/png" });
    const uncertain = new Blob([UNCERTAIN_BYTES], { type: "image/jpeg" });
    const forest = new Blob([JPEG_BYTES], { type: "image/jpeg" });
    const archive = await fixture(
      [
        {
          source: "pie mask.png",
          archivedName: "review/pie mask.png",
          category: "review",
          score: 0.55,
          margin: 0.02,
          candidate: "buildings",
          runnerUp: "graphics",
          status: "review",
          error: "",
        },
        {
          source: "album/uncertain.jpg",
          archivedName: "review/uncertain.jpg",
          category: "review",
          score: 0.51,
          margin: 0.01,
          candidate: "people",
          runnerUp: "nature",
          status: "review",
          error: "",
        },
        {
          source: "forest.jpg",
          archivedName: "nature/forest.jpg",
          category: "nature",
          score: 0.93,
          margin: 0.4,
          candidate: "nature",
          runnerUp: "people",
          status: "sorted",
          error: "",
        },
      ],
      [
        { name: "review/pie mask.png", data: pie },
        { name: "review/uncertain.jpg", data: uncertain },
        { name: "nature/forest.jpg", data: forest },
      ],
    );
    const items = [
      reviewItem({
        archivedName: "review/pie mask.png",
        category: "graphics",
        image: pie,
      }),
      reviewItem({
        archivedName: "review/uncertain.jpg",
        category: null,
        image: uncertain,
      }),
    ];

    const output = await reviewArchive(archive, items);
    const contents = await readZip(output);

    expect([...contents.keys()].sort()).toEqual([
      "graphics/pie mask.png",
      "nature/forest.jpg",
      "report.csv",
      "review/uncertain.jpg",
    ]);
    expect(contents.has("review/pie mask.png")).toBe(false);
    expect(new Uint8Array(await contents.get("graphics/pie mask.png")!.arrayBuffer())).toEqual(
      PNG_BYTES,
    );
    expect(await contents.get("review/uncertain.jpg")!.text()).toBe(
      new TextDecoder().decode(UNCERTAIN_BYTES),
    );
    expect(new Uint8Array(await contents.get("nature/forest.jpg")!.arrayBuffer())).toEqual(
      JPEG_BYTES,
    );

    const csv = await reportCsv(contents);

    expect(csv.startsWith(`\uFEFF${REPORT_HEADER}\r\n`)).toBe(true);
    expect(csv.replaceAll("\r\n", "")).not.toContain("\n");
    expect(csv.split("\r\n").filter((line) => line !== "")).toHaveLength(4);

    const rows = parseReportCsv(csv);
    const corrected = rows.find((row) => row.source === "pie mask.png");
    const skipped = rows.find((row) => row.source === "album/uncertain.jpg");
    const unrelated = rows.find((row) => row.source === "forest.jpg");

    expect(corrected).toEqual({
      source: "pie mask.png",
      archivedName: "review/pie mask.png",
      category: "graphics",
      score: 0.55,
      margin: 0.02,
      candidate: "buildings",
      runnerUp: "graphics",
      status: "sorted",
      error: "",
    });
    expect(skipped?.status).toBe("review");
    expect(skipped?.category).toBe("review");
    expect(unrelated).toEqual({
      source: "forest.jpg",
      archivedName: "nature/forest.jpg",
      category: "nature",
      score: 0.93,
      margin: 0.4,
      candidate: "nature",
      runnerUp: "people",
      status: "sorted",
      error: "",
    });
  });

  test("deduplicates a corrected file against an existing file in the target folder", async () => {
    const original = new Blob(["original"], { type: "image/png" });
    const corrected = new Blob(["corrected"], { type: "image/png" });
    const archive = await fixture(
      [
        {
          source: "logo.png",
          archivedName: "review/logo.png",
          category: "review",
          score: 0.5,
          margin: 0.01,
          candidate: "graphics",
          runnerUp: "people",
          status: "review",
          error: "",
        },
        {
          source: "album/logo.png",
          archivedName: "graphics/logo.png",
          category: "graphics",
          score: 0.9,
          margin: 0.4,
          candidate: "graphics",
          runnerUp: "people",
          status: "sorted",
          error: "",
        },
      ],
      [
        { name: "review/logo.png", data: corrected },
        { name: "graphics/logo.png", data: original },
      ],
    );

    const contents = await readZip(
      await reviewArchive(archive, [
        reviewItem({
          archivedName: "review/logo.png",
          category: "graphics",
          image: corrected,
        }),
      ]),
    );

    expect([...contents.keys()].sort()).toEqual([
      "graphics/logo (2).png",
      "graphics/logo.png",
      "report.csv",
    ]);
    expect(await contents.get("graphics/logo.png")!.text()).toBe("original");
    expect(await contents.get("graphics/logo (2).png")!.text()).toBe("corrected");

    const rows = parseReportCsv(await reportCsv(contents));

    expect(rows[0].archivedName).toBe("review/logo.png");
    expect(rows[0].category).toBe("graphics");
    expect(rows[0].status).toBe("sorted");
    expect(rows[1]).toMatchObject({ archivedName: "graphics/logo.png", status: "sorted" });
  });
});
