import { quantizeEmbedding } from "../library/quantize";
import { findSimilar, searchIndexedPhotos } from "../library/search";
import { allIndexedPhotos } from "../library/store";
import type { IndexedPhoto } from "../library/types";

export type LibraryQueries = {
  loadLibrary(): Promise<IndexedPhoto[]>;
  searchLibrary(query: string): Promise<IndexedPhoto[]>;
  findSimilarPhotos(id: string): Promise<IndexedPhoto[]>;
};

/**
 * Local-only library queries. `embedText` is supplied by the shared model engine,
 * so text search reuses the worker's cached text tower instead of a second session.
 */
export function createLibraryQueries(
  embedText: (text: string) => Promise<number[]>,
): LibraryQueries {
  return {
    async loadLibrary() {
      const records = await allIndexedPhotos();
      return records.sort(
        (a, b) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      );
    },
    async searchLibrary(query) {
      const embedding = quantizeEmbedding(await embedText(query));
      const records = await allIndexedPhotos();
      return searchIndexedPhotos(records, embedding);
    },
    async findSimilarPhotos(id) {
      const records = await allIndexedPhotos();
      return findSimilar(records, id);
    },
  };
}
