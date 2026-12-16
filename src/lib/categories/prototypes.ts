import type { IndexedPhoto } from "../library/types";
import type { Correction } from "./types";

const QUANTIZATION = 127;
const TEXT_WEIGHT = 0.7;
const PROTOTYPE_WEIGHT = 0.3;

function normalize(vector: readonly number[]): number[] {
  let squared = 0;

  for (const value of vector) {
    squared += value * value;
  }

  const norm = Math.sqrt(squared);

  return norm === 0 ? [...vector] : vector.map((value) => value / norm);
}

/** Undoes the int8 quantization and puts examples on a comparable scale. */
function dequantize(embedding: Int8Array): number[] | undefined {
  if (embedding.length === 0) {
    return undefined;
  }

  return normalize(Array.from(embedding, (value) => value / QUANTIZATION));
}

function average(vectors: readonly number[][], dimension: number): number[] {
  const sum = Array.from({ length: dimension }, () => 0);

  for (const vector of vectors) {
    for (let index = 0; index < dimension; index += 1) {
      sum[index] += vector[index];
    }
  }

  return sum.map((value) => value / vectors.length);
}

/**
 * Builds one unit prototype per label from photos the user moved there.
 * Corrections are the source of truth: their `to` label survives `store.rename`
 * migrations, while a stale `IndexedPhoto.category` may not.
 */
export function categoryPrototypes(
  records: readonly IndexedPhoto[],
  corrections: readonly Correction[],
  minExamples = 3,
): Record<string, number[]> {
  const examplesByLabel = new Map<string, Set<string>>();

  for (const { source, archivedName, to } of corrections) {
    if (!to) {
      continue;
    }

    for (const record of records) {
      if (record.source === source || record.archivedName === archivedName) {
        let ids = examplesByLabel.get(to);
        if (ids === undefined) {
          ids = new Set();
          examplesByLabel.set(to, ids);
        }
        ids.add(record.id);
      }
    }
  }

  const prototypes: Record<string, number[]> = {};

  for (const [label, ids] of examplesByLabel) {
    const vectors: number[][] = [];
    let dimension = 0;

    for (const record of records) {
      if (!ids.has(record.id)) {
        continue;
      }
      const vector = dequantize(record.embedding);
      if (vector === undefined) {
        continue;
      }
      if (dimension === 0) {
        dimension = vector.length;
      } else if (vector.length !== dimension) {
        continue;
      }
      vectors.push(vector);
    }

    if (vectors.length < minExamples || vectors.length === 0) {
      continue;
    }
    prototypes[label] = normalize(average(vectors, dimension));
  }

  return prototypes;
}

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

  return normalize(blended);
}
