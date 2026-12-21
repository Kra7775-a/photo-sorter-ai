import { cosineSimilarity, DUPLICATE_THRESHOLD } from "../library/duplicates";

export { DUPLICATE_THRESHOLD };

export const DUPLICATES_FOLDER = "duplicates";

export type DuplicateMatch = {
  original: string;
  exact: boolean;
  message: string;
};

type TrackedEntry = {
  archivedName: string;
  // Root of the duplicate group: the earliest non-review entry.
  originalName: string;
  embedding: readonly number[];
  hash?: string;
  readBytes: () => Promise<ArrayBuffer>;
};

type Trackable = {
  archivedName: string;
  embedding: readonly number[];
  readBytes: () => Promise<ArrayBuffer>;
};

export type DuplicateTracker = {
  find(embedding: readonly number[], image: Blob): Promise<DuplicateMatch | undefined>;
  track(entry: Trackable, duplicate?: DuplicateMatch): void;
};

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);

  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Per-run duplicate tracker. The SHA-256 hash is computed only when an
 * embedding pair clears the threshold, and it is cached on the entry.
 */
export function createDuplicateTracker(): DuplicateTracker {
  const tracked: TrackedEntry[] = [];

  async function hashOf(entry: TrackedEntry): Promise<string> {
    entry.hash ??= await sha256Hex(await entry.readBytes());

    return entry.hash;
  }

  async function find(
    embedding: readonly number[],
    image: Blob,
  ): Promise<DuplicateMatch | undefined> {
    if (embedding.length === 0) {
      return undefined;
    }

    let currentHash: string | undefined;
    let near: string | undefined;

    for (const trackedEntry of tracked) {
      const score = cosineSimilarity(trackedEntry.embedding, embedding);

      if (score === undefined || score < DUPLICATE_THRESHOLD) {
        continue;
      }

      currentHash ??= await sha256Hex(await image.arrayBuffer());

      if ((await hashOf(trackedEntry)) === currentHash) {
        return {
          original: trackedEntry.originalName,
          exact: true,
          message: `exact duplicate of ${trackedEntry.originalName}`,
        };
      }

      near ??= trackedEntry.originalName;
    }

    return near === undefined
      ? undefined
      : { original: near, exact: false, message: `near-duplicate of ${near}` };
  }

  function track(entry: Trackable, duplicate?: DuplicateMatch): void {
    if (entry.embedding.length === 0) {
      return;
    }

    tracked.push({
      ...entry,
      originalName: duplicate?.original ?? entry.archivedName,
    });
  }

  return { find, track };
}
