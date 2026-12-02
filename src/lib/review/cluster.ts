import type { ReviewItem } from "./types";

export const CLUSTER_THRESHOLD = 0.82;

export type ReviewCluster = {
  id: string;
  items: ReviewItem[];
  centroid: number[];
};

type Bucket = {
  items: ReviewItem[];
  sum: number[];
  centroid: number[];
};

function usableEmbedding(value: number[] | undefined): number[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || !value.every(Number.isFinite)) {
    return undefined;
  }

  return value;
}

function dot(a: readonly number[], b: readonly number[]): number | undefined {
  if (a.length !== b.length) {
    return undefined;
  }

  let result = 0;

  for (let i = 0; i < a.length; i++) {
    result += a[i] * b[i];
  }

  return result;
}

function normalize(vector: readonly number[]): number[] {
  let squared = 0;

  for (const value of vector) {
    squared += value * value;
  }

  const norm = Math.sqrt(squared);

  return norm === 0 ? [...vector] : vector.map((value) => value / norm);
}

/** Greedy leader clustering of unresolved review items by cosine similarity. */
export function clusterItems(items: readonly ReviewItem[]): ReviewCluster[] {
  const buckets: Bucket[] = [];

  for (const item of items) {
    if (item.category !== null) {
      continue;
    }

    const embedding = usableEmbedding(item.embedding);

    if (embedding === undefined) {
      buckets.push({ items: [item], sum: [], centroid: [] });
      continue;
    }

    const leader = buckets.findIndex((bucket) => {
      const similarity = dot(embedding, bucket.centroid);

      return similarity !== undefined && similarity >= CLUSTER_THRESHOLD;
    });

    if (leader === -1) {
      buckets.push({ items: [item], sum: [...embedding], centroid: normalize(embedding) });
      continue;
    }

    const bucket = buckets[leader];
    bucket.items.push(item);

    for (let i = 0; i < embedding.length; i++) {
      bucket.sum[i] += embedding[i];
    }

    bucket.centroid = normalize(bucket.sum);
  }

  return buckets.map((bucket, index) => ({
    id: `c-${index}`,
    items: bucket.items,
    centroid: bucket.centroid,
  }));
}
