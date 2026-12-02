import { openDB, type DBSchema } from "idb";

import type { ReviewItem } from "./types";

const DB_NAME = "photo-sorter-sync";
const DB_VERSION = 3;

export type ReviewStore = {
  getPending(runId: string): Promise<ReviewItem[]>;
  getLatestPendingRunId(): Promise<string | null>;
  putRun(runId: string, items: readonly ReviewItem[], archive: Blob): Promise<void>;
  setCategory(id: string, category: string | null): Promise<void>;
  clearRun(runId: string): Promise<void>;
  getArchive(runId: string): Promise<Blob | null>;
  close(): void;
};

type ReviewDb = DBSchema & {
  runs: { key: string; value: unknown };
  settings: { key: string; value: unknown };
  outbox: { key: string; value: unknown };
  reviewItems: { key: string; value: ReviewItem; indexes: { byRun: string } };
  reviewArchives: { key: string; value: Blob };
  // Owned by src/lib/categories; values are opaque to the review slice.
  categories: { key: string; value: unknown };
  corrections: { key: string; value: unknown; indexes: { byRun: string } };
};

/** Opens the local review queue in the shared sync database; no server calls. */
export async function openReviewStore(): Promise<ReviewStore> {
  const db = await openDB<ReviewDb>(DB_NAME, DB_VERSION, {
    upgrade(database) {
      // Both stores share one database, so every upgrade is idempotent and
      // creates the full schema regardless of which store opens first.
      if (!database.objectStoreNames.contains("runs")) {
        database.createObjectStore("runs", { keyPath: "clientRunId" });
      }
      if (!database.objectStoreNames.contains("settings")) {
        database.createObjectStore("settings");
      }
      if (!database.objectStoreNames.contains("outbox")) {
        database.createObjectStore("outbox");
      }
      if (!database.objectStoreNames.contains("reviewItems")) {
        const items = database.createObjectStore("reviewItems", { keyPath: "id" });
        items.createIndex("byRun", "runId");
      }
      if (!database.objectStoreNames.contains("reviewArchives")) {
        database.createObjectStore("reviewArchives");
      }
      if (!database.objectStoreNames.contains("categories")) {
        database.createObjectStore("categories", { keyPath: "label" });
      }
      if (!database.objectStoreNames.contains("corrections")) {
        const corrections = database.createObjectStore("corrections", { keyPath: "id" });
        corrections.createIndex("byRun", "runId");
      }
    },
  });

  return {
    getPending: (runId) => db.getAllFromIndex("reviewItems", "byRun", runId),
    getLatestPendingRunId: async () => {
      const items = await db.getAll("reviewItems");
      let latest: ReviewItem | undefined;
      for (const entry of items) {
        if (!latest || entry.createdAt > latest.createdAt) {
          latest = entry;
        }
      }
      return latest?.runId ?? null;
    },
    putRun: async (runId, items, archive) => {
      const tx = db.transaction(["reviewItems", "reviewArchives"], "readwrite");
      const reviewItems = tx.objectStore("reviewItems");
      await Promise.all([
        ...items.map((entry) => reviewItems.put(entry)),
        tx.objectStore("reviewArchives").put(archive, runId),
        tx.done,
      ]);
    },
    setCategory: async (id, category) => {
      const entry = await db.get("reviewItems", id);
      if (!entry) {
        return;
      }
      await db.put("reviewItems", { ...entry, category });
    },
    clearRun: async (runId) => {
      const tx = db.transaction(["reviewItems", "reviewArchives"], "readwrite");
      const reviewItems = tx.objectStore("reviewItems");
      const keys = await reviewItems.index("byRun").getAllKeys(runId);
      await Promise.all([
        ...keys.map((key) => reviewItems.delete(key)),
        tx.objectStore("reviewArchives").delete(runId),
        tx.done,
      ]);
    },
    getArchive: async (runId) => (await db.get("reviewArchives", runId)) ?? null,
    close: () => db.close(),
  };
}
