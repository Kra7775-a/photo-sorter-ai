/** Evidence captured when `sortArchive` defers an image into `review/`. */
export type ReviewDraft = {
  source: string;
  archivedName: string;
  candidate: string;
  runnerUp: string | null;
  score: number;
  margin: number | null;
  embedding: number[];
  image: Blob;
};

export type ReviewItem = ReviewDraft & {
  id: string;
  runId: string;
  category: string | null;
  createdAt: number;
};
