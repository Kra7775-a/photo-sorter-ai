/* eslint-disable max-lines -- one self-contained measurement run with inline metrics */
/**
 * Offline accuracy spike for the corrections-aware prototype change.
 *
 * Runs the fixed 120-photo sample twice in one fresh browser context:
 *   1. empty local index/corrections -> text embeddings only;
 *   2. corrections for a fixed training split -> prototypes blended in.
 *
 * Compares effective accuracy (review counts as an error) on the held-out
 * images, writes raw rows and metrics to docs/quality, and needs a Vite
 * server on :3000 plus /tmp/opencode/accuracy-120.zip. No server uploads.
 */
import { readFile, writeFile } from "node:fs/promises";

import { chromium, type Page } from "@playwright/test";

const BASE_URL = (process.env.BENCH_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const ZIP_PATH = process.env.ACCURACY_ZIP ?? "/tmp/opencode/accuracy-120.zip";
const TRUTH_PATH = "docs/quality/accuracy-sample-2026-12-02.json";
const OUTPUT_PATH = "docs/quality/accuracy-prototypes-2026-12-15.json";
const SPLIT_SEED = 20_261_215;
const MAX_TRAIN = 30;
const PER_LABEL = 3;
const LABELS = ["people", "food", "animals", "nature", "architecture", "art", "transport"];
const RESULT_TIMEOUT_MS = 40 * 60_000;
const DB_NAME = "photo-sorter-sync";

type Truth = Record<string, string>;
type Row = {
  source: string;
  archivedName: string;
  category: string;
  candidate: string;
  runnerUp: string | null;
  score: number | null;
  margin: number | null;
  status: string;
  error: string;
};
type DbRun = { clientRunId: string; createdAt: number; rows: Row[] };
type DbPhoto = {
  id: string;
  source: string;
  archivedName: string;
  category: string | null;
  status: string;
  embedding: number[];
};
type Correction = {
  id: string;
  runId: string;
  source: string;
  archivedName: string;
  from: string;
  to: string;
  at: number;
};
type DbState = { runs: DbRun[]; photos: DbPhoto[]; corrections: Correction[] };
type ClassMetric = {
  tp: number;
  fp: number;
  fn: number;
  support: number;
  precision: number;
  recall: number | null;
  f1: number | null;
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

/** Three per label where possible, then round-robin extras from the largest pools. */
function trainingSplit(truth: Truth): {
  train: string[];
  test: string[];
  byLabel: Record<string, string[]>;
} {
  const random = mulberry32(SPLIT_SEED);
  const pools: Record<string, string[]> = {};
  const chosen: Record<string, string[]> = {};

  for (const label of LABELS) {
    const ids = Object.keys(truth)
      .filter((source) => truth[source] === label)
      .sort();
    pools[label] = shuffled(ids, random);
    chosen[label] = pools[label].splice(0, Math.min(PER_LABEL, ids.length));
  }

  let remaining = MAX_TRAIN - Object.values(chosen).reduce((sum, ids) => sum + ids.length, 0);
  const order = LABELS.filter((label) => pools[label].length > 0).sort(
    (left, right) => pools[right].length - pools[left].length || left.localeCompare(right),
  );
  while (remaining > 0) {
    let picked = false;
    for (const label of order) {
      if (remaining === 0) {
        break;
      }
      const next = pools[label].shift();
      if (next !== undefined) {
        chosen[label].push(next);
        remaining -= 1;
        picked = true;
      }
    }
    if (!picked) {
      break;
    }
  }

  const train = Object.values(chosen).flat().sort();
  const test = Object.keys(truth)
    .filter((source) => !train.includes(source))
    .sort();

  if (train.length !== MAX_TRAIN || test.length !== 120 - MAX_TRAIN) {
    throw new Error(`Unexpected split size: ${train.length} train, ${test.length} test`);
  }

  return { train, test, byLabel: chosen };
}

function classMetrics(rows: readonly Row[], truth: Truth, label: string): ClassMetric {
  let tp = 0;
  let fp = 0;
  let fn = 0;

  for (const row of rows) {
    const predicted = row.status === "sorted" ? row.category : null;
    if (predicted === label && truth[row.source] === label) {
      tp += 1;
    } else if (predicted === label) {
      fp += 1;
    } else if (truth[row.source] === label) {
      fn += 1;
    }
  }

  const support = tp + fn;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = support > 0 ? tp / support : null;
  const f1 =
    precision > 0 && recall !== null && recall > 0
      ? (2 * precision * recall) / (precision + recall)
      : 0;

  return { tp, fp, fn, support, precision, recall, f1 };
}

function metrics(rows: readonly Row[], truth: Truth, scope: readonly string[]) {
  const wanted = new Set(scope);
  const scoped = rows.filter((row) => wanted.has(row.source));
  const sorted = scoped.filter((row) => row.status === "sorted");
  const correct = sorted.filter((row) => truth[row.source] === row.category).length;
  const classes = Object.fromEntries(
    LABELS.map((label) => [label, classMetrics(scoped, truth, label)]),
  ) as Record<string, ClassMetric>;
  const values = LABELS.map((label) => classes[label]);
  const support = values.reduce((sum, entry) => sum + entry.support, 0);
  const weighted = (pick: (entry: ClassMetric) => number): number =>
    support === 0
      ? 0
      : values.reduce((sum, entry) => sum + pick(entry) * entry.support, 0) / support;
  const macro = (pick: (entry: ClassMetric) => number): number =>
    values.reduce((sum, entry) => sum + pick(entry), 0) / values.length;

  return {
    total: scoped.length,
    sorted: sorted.length,
    review: scoped.filter((row) => row.status === "review").length,
    correct,
    accuracyOverSorted: sorted.length === 0 ? 0 : correct / sorted.length,
    effectiveAccuracy: scoped.length === 0 ? 0 : correct / scoped.length,
    macroPrecision: macro((entry) => entry.precision),
    macroRecall: macro((entry) => entry.recall ?? 0),
    macroF1: macro((entry) => entry.f1 ?? 0),
    weightedPrecision: weighted((entry) => entry.precision),
    weightedRecall: weighted((entry) => entry.recall ?? 0),
    weightedF1: weighted((entry) => entry.f1 ?? 0),
    classes,
  };
}

/** One IndexedDB round trip: optional correction writes, then a consistent read. */
function accessDb(page: Page, records: readonly Correction[] = []): Promise<DbState> {
  return page.evaluate(
    ({ databaseName, entries }) =>
      new Promise<DbState>((resolve, reject) => {
        const open = indexedDB.open(databaseName);
        open.onerror = () => reject(open.error ?? new Error("IndexedDB open failed"));
        open.onsuccess = () => {
          const db = open.result;
          const mode: IDBTransactionMode = entries.length > 0 ? "readwrite" : "readonly";
          const tx = db.transaction(["runs", "photoIndex", "corrections"], mode);
          if (entries.length > 0) {
            const store = tx.objectStore("corrections");
            for (const entry of entries) {
              store.put(entry);
            }
          }
          const runs = tx.objectStore("runs").getAll();
          const photos = tx.objectStore("photoIndex").getAll();
          const corrections = tx.objectStore("corrections").getAll();
          tx.oncomplete = () => {
            resolve({
              runs: runs.result as DbRun[],
              photos: (
                photos.result as (Omit<DbPhoto, "embedding"> & { embedding: Int8Array })[]
              ).map((photo) => ({ ...photo, embedding: Array.from(photo.embedding) })),
              corrections: corrections.result as Correction[],
            });
            db.close();
          };
          tx.onerror = () => reject(tx.error ?? new Error("IndexedDB access failed"));
        };
      }),
    { databaseName: DB_NAME, entries: records },
  );
}

async function applyPreset(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Use preset…" }).click();
  const dialog = page.getByRole("dialog", { name: "Replace categories?" });
  await dialog.getByRole("radio", { name: /Photo archive/ }).check();
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await page.waitForFunction(
    (expected) => localStorage.getItem("photo-sorter-labels") === expected,
    LABELS.join("\n"),
    { timeout: 30_000 },
  );
}

async function sortZip(page: Page): Promise<void> {
  await page.locator('input[accept=".zip,application/zip"]').setInputFiles(ZIP_PATH);
  const result = page.locator("a[download]").first();
  await result.waitFor({ state: "visible", timeout: RESULT_TIMEOUT_MS });
}

function newestRows(state: DbState): Row[] {
  const newest = [...state.runs].sort((left, right) => right.createdAt - left.createdAt)[0];
  if (newest === undefined) {
    throw new Error("No sort run found in IndexedDB");
  }
  if (newest.rows.length !== 120) {
    throw new Error(`Expected 120 rows, found ${newest.rows.length}`);
  }
  return newest.rows;
}

async function main(): Promise<void> {
  const response = await fetch(`${BASE_URL}/`, { signal: AbortSignal.timeout(2000) });
  if (!response.ok) {
    throw new Error(`Vite is not answering on ${BASE_URL}`);
  }
  await response.body?.cancel();

  const sample = JSON.parse(await readFile(TRUTH_PATH, "utf8")) as { seed: number; labels: Truth };
  if (sample.seed !== 20_261_202 || Object.keys(sample.labels).length !== 120) {
    throw new Error("Unexpected ground-truth sample");
  }
  const truth = sample.labels;
  const split = trainingSplit(truth);
  const photoSet = new Set(Object.keys(truth));

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ baseURL: BASE_URL, acceptDownloads: true });
    const page = await context.newPage();
    const apiRequests: string[] = [];
    const consoleErrors: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.origin === BASE_URL && url.pathname.startsWith("/api/")) {
        apiRequests.push(request.url());
      }
    });
    page.on("console", (message) => {
      if (message.type() === "error") {
        consoleErrors.push(message.text());
      }
    });
    page.on("pageerror", (error) => consoleErrors.push(error.message));

    await page.goto("/app");
    await applyPreset(page);
    const before = await accessDb(page);
    if (before.runs.length !== 0 || before.photos.length !== 0 || before.corrections.length !== 0) {
      throw new Error("Baseline browser state is not empty");
    }
    await sortZip(page);
    const baselineState = await accessDb(page);
    const baselineRows = newestRows(baselineState);
    if (
      new Set(baselineRows.map((row) => row.source)).size !== 120 ||
      baselineRows.some((row) => !photoSet.has(row.source))
    ) {
      throw new Error("Baseline rows do not match the labelled sample");
    }

    await writeFile(
      "/tmp/opencode/accuracy-baseline-debug.json",
      `${JSON.stringify(
        {
          runs: baselineState.runs.map((run) => ({ ...run, rows: undefined })),
          photos: baselineState.photos.map((photo) => ({
            id: photo.id,
            source: photo.source,
            archivedName: photo.archivedName,
            category: photo.category,
            status: photo.status,
            embeddingLength: photo.embedding.length,
          })),
          rows: baselineRows,
        },
        null,
        2,
      )}\n`,
    );
    const indexedBySource = new Map(baselineState.photos.map((photo) => [photo.source, photo]));
    // Indexing is best effort: a failed thumbnail write can drop one batch. A
    // selected item without an embedding cannot become a prototype, so it moves
    // to the held-out set; the selection itself stays deterministic.
    const trainUsed = split.train.filter(
      (source) => indexedBySource.has(source) && baselineRows.some((row) => row.source === source),
    );
    const heldOut = [...photoSet].filter((source) => !trainUsed.includes(source)).sort();
    const corrections: Correction[] = trainUsed.map((source, index) => {
      const photo = indexedBySource.get(source);
      const row = baselineRows.find((entry) => entry.source === source);
      if (photo === undefined || row === undefined) {
        throw new Error(`Training photo missing from the baseline index: ${source}`);
      }
      return {
        id: `accuracy-train-${index}-${source}`,
        runId: "accuracy-train-20261215",
        source,
        archivedName: photo.archivedName,
        from: row.category,
        to: truth[source],
        at: 1_763_000_000_000 + index,
      };
    });
    const seeded = await accessDb(page, corrections);
    if (seeded.corrections.length !== trainUsed.length) {
      throw new Error("Training corrections were not stored");
    }

    await page.reload();
    await sortZip(page);
    const prototypeState = await accessDb(page);
    const prototypeRows = newestRows(prototypeState);
    if (
      new Set(prototypeRows.map((row) => row.source)).size !== 120 ||
      prototypeRows.some((row) => !photoSet.has(row.source))
    ) {
      throw new Error("Prototype rows do not match the labelled sample");
    }
    if (prototypeState.corrections.length !== trainUsed.length) {
      throw new Error("Corrections changed during the second sort");
    }

    const allIds = [...photoSet].sort();
    const baseline = {
      overall: metrics(baselineRows, truth, allIds),
      heldOut: metrics(baselineRows, truth, heldOut),
    };
    const prototypes = {
      overall: metrics(prototypeRows, truth, allIds),
      heldOut: metrics(prototypeRows, truth, heldOut),
    };
    const deltaPoints =
      (prototypes.heldOut.effectiveAccuracy - baseline.heldOut.effectiveAccuracy) * 100;

    const result = {
      seed: sample.seed,
      splitSeed: SPLIT_SEED,
      method: "review counts as an error; effective accuracy = correct sorted / total",
      split: {
        selected: split.train,
        used: trainUsed,
        dropped: split.train.filter((source) => !trainUsed.includes(source)),
        heldOut,
        byLabel: split.byLabel,
      },
      indexedPhotosAtBaseline: baselineState.photos.length,
      prototypeLabels: Object.fromEntries(
        LABELS.map((label) => [
          label,
          trainUsed.filter((source) => truth[source] === label).length,
        ]),
      ),
      baseline: { rows: baselineRows, metrics: baseline },
      prototypes: { rows: prototypeRows, metrics: prototypes },
      deltaPoints,
      apiRequests,
      consoleErrors,
      chromiumVersion: browser.version(),
    };
    await writeFile(OUTPUT_PATH, `${JSON.stringify(result, null, 2)}\n`);

    console.info(
      `baseline held-out ${baseline.heldOut.correct}/${baseline.heldOut.total} = ${(baseline.heldOut.effectiveAccuracy * 100).toFixed(1)}%; ` +
        `prototypes held-out ${prototypes.heldOut.correct}/${prototypes.heldOut.total} = ${(prototypes.heldOut.effectiveAccuracy * 100).toFixed(1)}%; ` +
        `delta ${deltaPoints.toFixed(1)} pp; API ${apiRequests.length}; console errors ${consoleErrors.length}`,
    );
    console.info(`raw results written to ${OUTPUT_PATH}`);
  } finally {
    await browser.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(`measure-prototypes failed: ${messageOf(error)}`);
  process.exitCode = 1;
}
