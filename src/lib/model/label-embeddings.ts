import type { Prototypes } from "./protocol";

const TEXT_WEIGHT = 0.7;
const PROTOTYPE_WEIGHT = 0.3;

/** Blends a label's text embedding with its local prototype without mutating either. */
export function blendLabelEmbedding(
  text: readonly number[],
  prototype: readonly number[] | undefined,
): number[] {
  if (prototype === undefined || text.length === 0 || prototype.length !== text.length) {
    return [...text];
  }

  const blended = text.map(
    (value, index) => TEXT_WEIGHT * value + PROTOTYPE_WEIGHT * prototype[index],
  );
  let squared = 0;

  for (const value of blended) {
    squared += value * value;
  }

  const norm = Math.sqrt(squared);

  return norm === 0 ? blended : blended.map((value) => value / norm);
}

/** Stable signature of the whole prototype set, so a changed vector is a new key. */
function prototypeFingerprint(prototypes: Prototypes): string {
  return Object.keys(prototypes)
    .sort()
    .map((label) => `${label}:${prototypes[label].join(",")}`)
    .join("|");
}

export type ComputeTextEmbeddings = (
  labels: readonly string[],
  hints: readonly (string | undefined)[],
) => Promise<number[][]>;

/**
 * Caches blended label embeddings on the main-thread-facing side of the worker.
 * The computed text embeddings are never mutated: blending always writes a new vector.
 */
export function createLabelEmbedder(compute: ComputeTextEmbeddings, maxCached = 8) {
  const cache = new Map<string, number[][]>();

  return async (
    labels: readonly string[],
    hints: readonly (string | undefined)[] = [],
    prototypes: Prototypes = {},
  ): Promise<number[][]> => {
    const key = [
      labels.join("\n"),
      hints.map((hint) => hint?.trim() ?? "").join("\n"),
      prototypeFingerprint(prototypes),
    ].join("\n");
    const cached = cache.get(key);

    if (cached) {
      return cached;
    }

    const text = await compute(labels, hints);
    const embeddings = text.map((vector, index) =>
      blendLabelEmbedding(vector, prototypes[labels[index]]),
    );

    if (cache.size >= maxCached) {
      const oldest = cache.keys().next().value;

      if (oldest !== undefined) {
        cache.delete(oldest);
      }
    }

    cache.set(key, embeddings);

    return embeddings;
  };
}
