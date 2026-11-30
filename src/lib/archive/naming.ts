/**
 * Formats the browser can decode and the model can consume. HEIC/TIFF are
 * deliberately absent: `createImageBitmap` rejects them in Chromium/Firefox,
 * so such files are reported as skipped instead of failing later.
 */
const IMAGE_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "jpe",
  "jfif",
  "png",
  "webp",
  "gif",
  "bmp",
  "avif",
]);

// Control characters are exactly what must be stripped from archive names.
// oxlint-disable-next-line eslint/no-control-regex
const ILLEGAL_FILENAME_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;

export type ReportStatus = "sorted" | "skipped" | "error" | "review";

export type ReportRow = {
  source: string;
  // Exact ZIP entry name. Synced runs created before the review bucket lack it.
  archivedName?: string;
  category: string;
  score: number | null;
  // Optional for synced runs created before the review bucket existed.
  margin?: number | null;
  candidate?: string;
  runnerUp?: string | null;
  status: ReportStatus;
  error: string;
};

const REPORT_HEADER = [
  "source",
  "archived_name",
  "category",
  "score",
  "margin",
  "candidate",
  "runner_up",
  "status",
  "error",
] as const;
const UTF8_BOM = "\uFEFF";

/** Last path segment; archives may contain both separators in malformed entries. */
export function baseName(path: string): string {
  const segments = path.split(/[\\/]/);
  let end = segments.length;

  while (end > 0 && segments[end - 1] === "") {
    end -= 1;
  }

  return end === 0 ? "" : segments[end - 1];
}

export function isImagePath(path: string): boolean {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");

  if (dot <= 0 || dot === name.length - 1) {
    return false;
  }

  return IMAGE_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

function truncate(value: string, max: number): string {
  const chars = Array.from(value);

  return chars.length <= max ? value : chars.slice(0, max).join("");
}

/** Keeps the extension when a long name has to be shortened. */
function truncateFileName(name: string, max: number): string {
  const chars = Array.from(name);

  if (chars.length <= max) {
    return name;
  }

  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? Array.from(name.slice(dot)) : [];
  const stem = dot > 0 ? Array.from(name.slice(0, dot)) : chars;

  if (extension.length === 0 || extension.length >= max) {
    return chars.slice(0, max).join("");
  }

  return `${stem.slice(0, max - extension.length).join("")}${extension.join("")}`;
}

function cleanName(value: string): string {
  return value
    .replaceAll(ILLEGAL_FILENAME_CHARS, "_")
    .replaceAll(/\s+/g, " ")
    .replace(/[. ]+$/, "")
    .trim();
}

/** Folder name taken from a model label; never contains path separators. */
export function safeFolderName(label: string): string {
  const cleaned = cleanName(label);

  return cleaned === "" ? "_unsorted" : truncate(cleaned, 64);
}

/** Original basename is kept, but stripped of anything a filesystem rejects. */
export function safeFileName(name: string): string {
  const cleaned = cleanName(name);

  return cleaned === "" ? "file" : truncateFileName(cleaned, 120);
}

/**
 * Adds ` (2)`, ` (3)`, … before the extension until the path is unused.
 * The set is mutated with the chosen path.
 */
export function uniquePath(path: string, used: Set<string>): string {
  if (!used.has(path)) {
    used.add(path);

    return path;
  }

  const slash = path.lastIndexOf("/");
  const directory = slash === -1 ? "" : path.slice(0, slash + 1);
  const name = slash === -1 ? path : path.slice(slash + 1);
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";

  let index = 2;
  let candidate = `${directory}${stem} (${index})${extension}`;

  while (used.has(candidate)) {
    index += 1;
    candidate = `${directory}${stem} (${index})${extension}`;
  }

  used.add(candidate);

  return candidate;
}

export function archiveOutputName(inputName: string): string {
  const trimmed = inputName.trim();

  if (trimmed === "") {
    return "sorted.zip";
  }

  const stem = trimmed.replace(/\.zip$/i, "");

  return `${stem === "" ? "photos" : stem}-sorted.zip`;
}

function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export function buildReportCsv(rows: readonly ReportRow[]): string {
  const lines = [REPORT_HEADER.join(",")];

  for (const row of rows) {
    lines.push(
      [
        row.source,
        row.archivedName ?? "",
        row.category,
        row.score === null ? "" : row.score.toFixed(4),
        row.margin == null ? "" : row.margin.toFixed(4),
        row.candidate ?? "",
        row.runnerUp ?? "",
        row.status,
        row.error,
      ]
        .map(csvField)
        .join(","),
    );
  }

  // BOM keeps non-ASCII filenames readable in Excel; CRLF is the CSV default.
  return `${UTF8_BOM}${lines.join("\r\n")}\r\n`;
}

/** Splits one CSV record, unescaping doubled quotes inside quoted cells. */
function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];

    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }

      continue;
    }

    if (char === '"' && cell === "") {
      quoted = true;
    } else if (char === ",") {
      cells.push(cell);
      cell = "";
    } else {
      cell += char;
    }
  }

  cells.push(cell);

  return cells;
}

function numericCell(value: string): number | null {
  if (value === "") {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) ? number : null;
}

/** Reads a report written by `buildReportCsv`, including legacy 8-column files. */
export function parseReportCsv(csv: string): ReportRow[] {
  const text = csv.startsWith(UTF8_BOM) ? csv.slice(UTF8_BOM.length) : csv;
  const [headerLine = "", ...dataLines] = text.split("\r\n").filter((line) => line !== "");

  if (headerLine === "") {
    return [];
  }

  const header = parseCsvLine(headerLine);
  const archivedColumn = header.indexOf("archived_name");
  const cell = (cells: string[], name: string): string => cells[header.indexOf(name)] ?? "";

  return dataLines.map((line) => {
    const cells = parseCsvLine(line);
    const runnerUp = cell(cells, "runner_up");

    return {
      source: cell(cells, "source"),
      archivedName: archivedColumn === -1 ? "" : (cells[archivedColumn] ?? ""),
      category: cell(cells, "category"),
      score: numericCell(cell(cells, "score")),
      margin: numericCell(cell(cells, "margin")),
      candidate: cell(cells, "candidate"),
      runnerUp: runnerUp === "" ? null : runnerUp,
      status: cell(cells, "status") as ReportStatus,
      error: cell(cells, "error"),
    };
  });
}
