import { downloadZip } from "client-zip";

import {
  baseName,
  buildReportCsv,
  parseReportCsv,
  safeFileName,
  safeFolderName,
  uniquePath,
} from "../archive/naming";
import { createZipLoader } from "../archive/sort";
import type { ReviewItem } from "./types";

const REPORT_NAME = "report.csv";
const REVIEW_PREFIX = "review/";

/** zip.js stays lazy so the review page only loads it when rebuilding. */
const loadZip = createZipLoader();

type OutputEntry = {
  name: string;
  input: Blob | string;
  lastModified?: Date;
};

/**
 * Rewrites a sorted archive with the user's review decisions applied. Files
 * assigned to a category move out of `review/`; unassigned ones stay put and
 * `report.csv` is rebuilt to match. No model or server calls are involved.
 */
export async function reviewArchive(archive: Blob, items: readonly ReviewItem[]): Promise<Blob> {
  const { BlobReader, BlobWriter, ZipReader } = await loadZip();
  const reader = new ZipReader(new BlobReader(archive), { useWebWorkers: false });
  const assigned = new Map<string, string>();

  for (const item of items) {
    if (item.category !== null) {
      assigned.set(item.archivedName, item.category);
    }
  }

  try {
    const entries = await reader.getEntries();
    const files = entries.filter((entry) => !entry.directory);
    // Reserve every path that will survive verbatim before computing new ones,
    // so a correction cannot collide with an existing file in its target folder.
    const targets = new Map<string, string>();
    const usedPaths = new Set<string>();

    for (const entry of files) {
      const name = entry.filename;
      const category = name.startsWith(REVIEW_PREFIX) ? assigned.get(name) : undefined;

      if (name === REPORT_NAME || category === undefined) {
        if (name !== REPORT_NAME) {
          usedPaths.add(name);
        }
      } else {
        targets.set(name, safeFolderName(category));
      }
    }

    // Map iteration follows archive order, so repeated names dedup consistently.
    const moves = new Map<string, string>();

    for (const [name, folder] of targets) {
      const file = safeFileName(baseName(name));
      moves.set(name, uniquePath(`${folder}/${file}`, usedPaths));
    }

    async function* outputEntries(): AsyncGenerator<OutputEntry> {
      let oldReport = "";

      for (const entry of files) {
        const name = entry.filename;
        const data = await entry.getData(new BlobWriter(), {
          checkCrc32: true,
          useWebWorkers: false,
        });

        if (name === REPORT_NAME) {
          oldReport = await data.text();
          continue;
        }

        yield { name: moves.get(name) ?? name, input: data, lastModified: entry.lastModDate };
      }

      const rows = parseReportCsv(oldReport);

      for (const row of rows) {
        const category = row.archivedName === undefined ? undefined : targets.get(row.archivedName);

        if (category !== undefined) {
          row.category = category;
          row.status = "sorted";
        }
      }

      yield { name: REPORT_NAME, input: buildReportCsv(rows), lastModified: new Date() };
    }

    const response = downloadZip(outputEntries(), { buffersAreUTF8: true });

    return await response.blob();
  } finally {
    await reader.close();
  }
}
