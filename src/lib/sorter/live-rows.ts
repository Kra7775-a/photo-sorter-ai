import type { Counts } from "#shared/counts";

import type { ReportRow } from "../archive/naming";

/** Recent result window size: enough context without growing object URL usage. */
export const LIVE_ROW_LIMIT = 12;

export type ArchiveRow = {
  source: string;
  category: string;
  status: ReportRow["status"];
  score?: number;
  url?: string;
};

/** Maps a report row into the bounded window, with a local URL when it has an image. */
export function archiveRowOf(
  row: ReportRow,
  image: Blob | undefined,
  createUrl: (blob: Blob) => string,
): ArchiveRow {
  return {
    source: row.source,
    category: row.category,
    status: row.status,
    ...(row.score === null ? {} : { score: row.score }),
    ...(image === undefined ? {} : { url: createUrl(image) }),
  };
}

type RowWithUrl = { url?: string };

/** Adds a row and revokes URLs of rows pushed outside the bounded window. */
export function pushLiveRow<T extends RowWithUrl>(
  rows: T[],
  row: T,
  revokeUrl: (url: string) => void,
): void {
  rows.push(row);

  for (const dropped of rows.splice(0, Math.max(0, rows.length - LIVE_ROW_LIMIT))) {
    if (dropped.url !== undefined) {
      revokeUrl(dropped.url);
    }
  }
}

/** Revokes every live URL and empties the window in place. */
export function clearLiveRows<T extends RowWithUrl>(
  rows: T[],
  revokeUrl: (url: string) => void,
): void {
  for (const row of rows) {
    if (row.url !== undefined) {
      revokeUrl(row.url);
    }
  }
  rows.length = 0;
}

export type LiveSnapshot = {
  archiveRows: ArchiveRow[];
  archiveLiveCounts: Counts;
};

function emptyCounts(): Counts {
  return { sorted: 0, skipped: 0, errors: 0, review: 0 };
}

/** Bounded thumbnail window plus counts accumulated over the whole archive. */
export function createLiveWindow(revokeUrl: (url: string) => void) {
  const rows: ArchiveRow[] = [];
  let counts = emptyCounts();

  function reset(): void {
    clearLiveRows(rows, revokeUrl);
    counts = emptyCounts();
  }

  function collect(
    row: ReportRow,
    image: Blob | undefined,
    createUrl: (blob: Blob) => string,
  ): void {
    pushLiveRow(rows, archiveRowOf(row, image, createUrl), revokeUrl);

    if (row.status === "error") {
      counts.errors += 1;
    } else if (row.status === "skipped") {
      counts.skipped += 1;
    } else if (row.status === "review") {
      counts.review = (counts.review ?? 0) + 1;
    } else {
      counts.sorted += 1;
    }
  }

  return {
    reset,
    collect,
    snapshot(): LiveSnapshot {
      return { archiveRows: [...rows], archiveLiveCounts: { ...counts } };
    },
  };
}
