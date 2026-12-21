/**
 * Cosine similarity over embeddings (Int8 bytes or normalized floats); undefined when unusable.
 * The formula is scale-invariant, so Int8 values can be compared without conversion.
 */
export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number | undefined {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return undefined;
  }

  let dot = 0;
  let left = 0;
  let right = 0;

  for (let index = 0; index < a.length; index += 1) {
    const x = a[index];
    const y = b[index];
    dot += x * y;
    left += x * x;
    right += y * y;
  }

  if (left === 0 || right === 0) {
    return undefined;
  }

  return dot / (Math.sqrt(left) * Math.sqrt(right));
}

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

/** Cosine threshold on normalized embeddings that marks a near-duplicate. */
export const DUPLICATE_THRESHOLD = 0.97;

/**
 * Groups exact duplicates (equal non-empty hash) and near-duplicates (cosine at or above the
 * threshold) into connected components. Each duplicate id maps to the earliest entry of its group.
 */
export function findDuplicates(
  entries: readonly { id: string; archivedName: string; embedding: Int8Array; hash?: string }[],
  threshold = DUPLICATE_THRESHOLD,
): Map<string, string> {
  const parent = Int32Array.from({ length: entries.length }, (_, index) => index);

  for (let left = 0; left < entries.length; left += 1) {
    for (let right = left + 1; right < entries.length; right += 1) {
      if (findRoot(parent, left) === findRoot(parent, right)) {
        continue;
      }

      const leftEntry = entries[left];
      const rightEntry = entries[right];
      const sharedHash =
        leftEntry.hash !== undefined && leftEntry.hash !== "" && leftEntry.hash === rightEntry.hash;

      if (sharedHash) {
        join(parent, left, right);
        continue;
      }

      const score = cosineSimilarity(leftEntry.embedding, rightEntry.embedding);

      if (score !== undefined && score >= threshold) {
        join(parent, left, right);
      }
    }
  }

  const duplicates = new Map<string, string>();

  for (let index = 0; index < entries.length; index += 1) {
    const root = findRoot(parent, index);

    if (root !== index) {
      duplicates.set(entries[index].id, entries[root].id);
    }
  }

  return duplicates;
}
