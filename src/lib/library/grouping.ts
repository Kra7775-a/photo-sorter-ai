import { findDuplicates } from "./duplicates";
import type { IndexedPhoto } from "./types";

/** One calendar-day bucket of indexed photos, ready for a timeline heading. */
export type DayGroup = {
  key: string;
  label: string;
  photos: IndexedPhoto[];
};

export type LibraryFilters = {
  year?: number;
  camera?: string;
};

/** One duplicate cluster: its earliest photo followed by every later copy. */
export type DuplicateCluster = {
  id: string;
  photos: IndexedPhoto[];
};

const UNDATED_KEY = "undated";
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const pad = (value: number): string => String(value).padStart(2, "0");

const isTimestamp = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(value) && Number.isFinite(new Date(value).getTime());

/** Local calendar day; zero padding keeps the key sortable as text. */
function dayKey(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dayLabel(key: string): string {
  const [year, month, day] = key.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

/** Capture year in the viewer's local time zone, or undefined without a date. */
export function captureYear(photo: IndexedPhoto): number | undefined {
  return isTimestamp(photo.takenAt) ? new Date(photo.takenAt).getFullYear() : undefined;
}

/**
 * Buckets records by the local day of `takenAt`: newest day first, undated
 * photos in a single trailing "Undated" group, input order kept inside a group.
 */
export function groupByDay(records: readonly IndexedPhoto[]): DayGroup[] {
  const buckets = new Map<string, IndexedPhoto[]>();

  for (const photo of records) {
    const key = isTimestamp(photo.takenAt) ? dayKey(photo.takenAt) : UNDATED_KEY;
    const bucket = buckets.get(key);

    if (bucket === undefined) {
      buckets.set(key, [photo]);
    } else {
      bucket.push(photo);
    }
  }

  return [...buckets.entries()]
    .sort(([left], [right]) => {
      if (left === right) {
        return 0;
      }
      if (left === UNDATED_KEY) {
        return 1;
      }
      if (right === UNDATED_KEY) {
        return -1;
      }
      return left < right ? 1 : -1;
    })
    .map(([key, photos]) => ({
      key,
      label: key === UNDATED_KEY ? "Undated" : dayLabel(key),
      photos,
    }));
}

/**
 * Applies the year and camera selects in a single pass. An undefined or empty
 * filter means "all"; a year filter drops records without a capture date.
 */
export function filterLibrary(
  records: readonly IndexedPhoto[],
  { year, camera }: LibraryFilters,
): IndexedPhoto[] {
  const byYear = year !== undefined;
  const byCamera = camera !== undefined && camera !== "";
  const result: IndexedPhoto[] = [];

  for (const photo of records) {
    if (byYear && captureYear(photo) !== year) {
      continue;
    }
    if (byCamera && photo.camera !== camera) {
      continue;
    }
    result.push(photo);
  }

  return result;
}

/**
 * Turns a duplicate map (duplicate id → original id) into clusters led by their
 * original, ordered by the original's position in `records`. Unknown originals
 * and self-references are ignored so a stale map cannot render a phantom card.
 */
export function clusterDuplicates(
  records: readonly IndexedPhoto[],
  duplicates: ReadonlyMap<string, string>,
): DuplicateCluster[] {
  const byId = new Map<string, IndexedPhoto>();
  const position = new Map<string, number>();

  for (const [index, photo] of records.entries()) {
    byId.set(photo.id, photo);
    position.set(photo.id, index);
  }

  const members = new Map<string, IndexedPhoto[]>();

  for (const photo of records) {
    const original = duplicates.get(photo.id);

    if (original === undefined || original === photo.id || !byId.has(original)) {
      continue;
    }

    const group = members.get(original);

    if (group === undefined) {
      members.set(original, [photo]);
    } else {
      group.push(photo);
    }
  }

  const clusters: DuplicateCluster[] = [];

  for (const [originalId, photos] of members) {
    const original = byId.get(originalId);

    if (original !== undefined) {
      clusters.push({ id: originalId, photos: [original, ...photos] });
    }
  }

  return clusters.sort(
    (left, right) => (position.get(left.id) ?? 0) - (position.get(right.id) ?? 0),
  );
}

/**
 * Clusters indexed photos by embedding similarity (and a stored hash if one is
 * ever added). Each group is led by the earliest photo that matched.
 */
export function duplicateClusters(
  records: readonly IndexedPhoto[],
  threshold?: number,
): DuplicateCluster[] {
  const duplicates = findDuplicates(
    records.map((photo) => ({
      id: photo.id,
      archivedName: photo.archivedName,
      embedding: photo.embedding,
    })),
    threshold,
  );

  return clusterDuplicates(records, duplicates);
}
