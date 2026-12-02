import type { ReviewStore } from "./store";
import type { ReviewDraft, ReviewItem } from "./types";

export type ReviewCapture = {
  onReview: (item: ReviewDraft) => void;
  commit: (runId: string, archive: Blob) => Promise<number>;
  discard: () => void;
};

/**
 * Buffers review drafts during a sort and persists them only after the whole
 * archive run has been recorded, so failures leave no orphaned records.
 */
export function createReviewCapture(store: ReviewStore, now: () => number): ReviewCapture {
  let drafts: ReviewDraft[] = [];

  return {
    onReview: (item) => {
      drafts.push(item);
    },
    commit: async (runId, archive) => {
      const items: ReviewItem[] = drafts.map((draft, index) => ({
        ...draft,
        id: `${runId}-${index}`,
        runId,
        category: null,
        createdAt: now(),
        embedding: draft.embedding,
      }));
      await store.putRun(runId, items, archive);
      drafts = [];
      return items.length;
    },
    discard: () => {
      drafts = [];
    },
  };
}
