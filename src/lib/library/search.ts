import type { IndexedPhoto } from "./types";

type Scored = { photo: IndexedPhoto; score: number };

/** Cosine similarity over int8 bytes; dividing by 127 undoes quantization. */
function cosine(a: Int8Array, b: Int8Array): number | undefined {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return undefined;
  }

  let dot = 0;
  let left = 0;
  let right = 0;

  for (let index = 0; index < a.length; index += 1) {
    const x = a[index] / 127;
    const y = b[index] / 127;
    dot += x * y;
    left += x * x;
    right += y * y;
  }

  if (left === 0 || right === 0) {
    return undefined;
  }

  return dot / (Math.sqrt(left) * Math.sqrt(right));
}

const compareIds = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function rank(scored: Scored[]): IndexedPhoto[] {
  scored.sort((a, b) => b.score - a.score || compareIds(a.photo.id, b.photo.id));
  return scored.map((entry) => entry.photo);
}

function sliceWindow<T>(items: readonly T[], limit: number, offset: number): T[] {
  if (limit <= 0) {
    return [];
  }

  return items.slice(Math.max(0, Math.floor(offset)), Math.max(0, Math.floor(offset)) + limit);
}

/** Ranks locally indexed photos by similarity to a text query embedding. */
export function searchIndexedPhotos(
  records: readonly IndexedPhoto[],
  query: Int8Array,
  limit = 60,
  offset = 0,
): IndexedPhoto[] {
  const scored: Scored[] = [];

  for (const photo of records) {
    const score = cosine(photo.embedding, query);

    if (score !== undefined) {
      scored.push({ photo, score });
    }
  }

  return sliceWindow(rank(scored), limit, offset);
}

/** Ranks other photos by similarity to one stored photo, never returning itself. */
export function findSimilar(
  records: readonly IndexedPhoto[],
  id: string,
  limit = 12,
): IndexedPhoto[] {
  const source = records.find((photo) => photo.id === id);

  if (source === undefined) {
    return [];
  }

  const scored: Scored[] = [];

  for (const photo of records) {
    if (photo.id === id) {
      continue;
    }

    const score = cosine(photo.embedding, source.embedding);

    if (score !== undefined) {
      scored.push({ photo, score });
    }
  }

  return sliceWindow(rank(scored), limit, 0);
}
