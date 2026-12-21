import type { DBSchema } from "idb";

/** A compact, local-only index entry for one sorted photo. Never uploaded. */
export type IndexedPhoto = {
  id: string;
  runId: string;
  source: string;
  archivedName: string;
  category: string | null;
  status: string;
  score: number;
  embedding: Int8Array;
  thumbnail?: Blob;
  createdAt: number;
  /** Optional EXIF-derived fields; absent when the format or file has no metadata. */
  takenAt?: number;
  camera?: string;
  gps?: { latitude: number; longitude: number };
  width?: number;
  height?: number;
};

/** Schema owned by the library slice; stores owned by other slices are opaque here. */
export type PhotoDb = DBSchema & {
  runs: { key: string; value: unknown };
  settings: { key: string; value: unknown };
  outbox: { key: string; value: unknown };
  reviewItems: { key: string; value: unknown; indexes: { byRun: string } };
  reviewArchives: { key: string; value: unknown };
  categories: { key: string; value: unknown };
  corrections: { key: string; value: unknown; indexes: { byRun: string } };
  photoIndex: { key: string; value: IndexedPhoto; indexes: { byRun: string } };
};
