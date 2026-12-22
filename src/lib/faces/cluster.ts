import { cosineSimilarity } from "../library/duplicates";
import type { FaceRecord } from "./store";

/**
 * Cosine threshold for grouping face descriptors into one person.
 *
 * Measured on 2026-12-22: 17 identities from a 200-photo sample. Same-person
 * pairs were the original crop against realistic variants (rescale, JPEG
 * quality, brightness): min cosine 0.708. Different-person pairs: max 0.570.
 * The gap midpoint is ~0.64, and F1 is perfect across 0.6–0.7 on this set.
 * The sample is small and variant pairs vary less than two real photos of a
 * person, so re-measure with more identities before trusting it fully.
 */
export const FACE_THRESHOLD = 0.64;

/** One person candidate: global face indices and the photos they came from. */
export type FaceCluster = {
  /** Indices into the flattened faces of the input records, ascending. */
  faces: number[];
  /** Distinct photo ids, ordered by first occurrence. */
  photoIds: string[];
};

type FaceEntry = {
  /** Position in the flattened input, counting skipped faces. */
  index: number;
  photoId: string;
  embedding: Float64Array;
};

function findRoot(parent: Int32Array, index: number): number {
  let current = index;

  // Path halving keeps the amortized cost near constant without a second pass.
  while (parent[current] !== current) {
    parent[current] = parent[parent[current]];
    current = parent[current];
  }

  return current;
}

function join(parent: Int32Array, left: number, right: number): void {
  const leftRoot = findRoot(parent, left);
  const rightRoot = findRoot(parent, right);

  // The smaller index always wins, so a component's root is its earliest entry.
  if (leftRoot < rightRoot) {
    parent[rightRoot] = leftRoot;
  } else {
    parent[leftRoot] = rightRoot;
  }
}

/**
 * Reads a stored descriptor as normalized floats. Face descriptors are
 * Int8-quantized (1024-d for Human), so dividing by 127 restores the [-1, 1]
 * scale; cosine is scale-invariant, which keeps float descriptors working too.
 * Empty and all-zero vectors carry no identity and are skipped.
 */
function normalize(values: readonly number[]): Float64Array | undefined {
  if (values.length === 0) {
    return undefined;
  }

  const normalized = new Float64Array(values.length);
  let norm = 0;

  for (let index = 0; index < values.length; index += 1) {
    const value = values[index] / 127;
    normalized[index] = value;
    norm += value * value;
  }

  return norm === 0 ? undefined : normalized;
}

/**
 * The most common descriptor length. Embeddings from different model
 * versions cannot be compared, so only this dimension takes part in
 * clustering; ties go to the smaller length to stay order-independent.
 */
function dominantLength(entries: readonly FaceEntry[]): number {
  const counts = new Map<number, number>();

  for (const entry of entries) {
    const length = entry.embedding.length;
    counts.set(length, (counts.get(length) ?? 0) + 1);
  }

  let best = 0;
  let bestCount = 0;

  for (const [length, count] of counts) {
    if (count > bestCount || (count === bestCount && length < best)) {
      best = length;
      bestCount = count;
    }
  }

  return best;
}

/** Flattens the records into usable faces, keeping the global input indices. */
function collectFaces(records: readonly FaceRecord[]): FaceEntry[] {
  const entries: FaceEntry[] = [];
  let index = 0;

  for (const record of records) {
    for (const face of record.faces) {
      const embedding = normalize(face.embedding);

      if (embedding !== undefined) {
        entries.push({ index, photoId: record.photoId, embedding });
      }

      index += 1;
    }
  }

  const expected = dominantLength(entries);

  return entries.filter((entry) => entry.embedding.length === expected);
}

/** Joins every pair of faces whose cosine reaches the threshold. */
function connect(entries: readonly FaceEntry[], threshold: number): Int32Array {
  const parent = Int32Array.from({ length: entries.length }, (_, index) => index);

  for (let left = 0; left < entries.length; left += 1) {
    for (let right = left + 1; right < entries.length; right += 1) {
      if (findRoot(parent, left) === findRoot(parent, right)) {
        continue;
      }

      const score = cosineSimilarity(entries[left].embedding, entries[right].embedding);

      if (score !== undefined && score >= threshold) {
        join(parent, left, right);
      }
    }
  }

  return parent;
}

/** Emits components in first-appearance order with ascending face indices. */
function collectClusters(entries: readonly FaceEntry[], parent: Int32Array): FaceCluster[] {
  const clusters = new Map<number, FaceCluster>();

  for (let position = 0; position < entries.length; position += 1) {
    const entry = entries[position];
    const root = findRoot(parent, position);
    let cluster = clusters.get(root);

    if (cluster === undefined) {
      cluster = { faces: [], photoIds: [] };
      clusters.set(root, cluster);
    }

    cluster.faces.push(entry.index);

    if (!cluster.photoIds.includes(entry.photoId)) {
      cluster.photoIds.push(entry.photoId);
    }
  }

  return [...clusters.values()];
}

/**
 * Groups every face descriptor into person candidates by cosine similarity.
 * The result is deterministic: faces keep input order, clusters start at their
 * earliest face, and a photo is listed once per cluster.
 */
export function clusterFaces(
  records: readonly FaceRecord[],
  threshold = FACE_THRESHOLD,
): FaceCluster[] {
  const entries = collectFaces(records);

  return collectClusters(entries, connect(entries, threshold));
}
