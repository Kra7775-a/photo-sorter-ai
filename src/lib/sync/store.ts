import { openDB, type DBSchema } from "idb";

import type { SyncRun, SyncSettings } from "./types";

const DB_NAME = "photo-sorter-sync";
const DB_VERSION = 3;
const SETTINGS_KEY = "current";

type SyncDb = DBSchema & {
  runs: { key: string; value: SyncRun };
  settings: { key: string; value: SyncSettings };
  outbox: { key: string; value: string };
  // Shared with the review slice; its types are owned by src/lib/review.
  reviewItems: { key: string; value: unknown; indexes: { byRun: string } };
  reviewArchives: { key: string; value: unknown };
  // Owned by src/lib/categories; values are opaque to the sync slice.
  categories: { key: string; value: unknown };
  corrections: { key: string; value: unknown; indexes: { byRun: string } };
};

export type SyncStore = {
  getRuns(): Promise<SyncRun[]>;
  putRuns(runs: SyncRun[]): Promise<void>;
  deleteRuns(ids: string[]): Promise<void>;
  getSettings(): Promise<SyncSettings | null>;
  putSettings(settings: SyncSettings): Promise<void>;
  getOutbox(): Promise<string[]>;
  setOutbox(ids: string[]): Promise<void>;
  close(): void;
};

/** Opens the offline-first database; store creation is idempotent across both v2 consumers. */
export async function openStore(): Promise<SyncStore> {
  const db = await openDB<SyncDb>(DB_NAME, DB_VERSION, {
    upgrade(database) {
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
    getRuns: () => db.getAll("runs"),
    putRuns: async (runs) => {
      const tx = db.transaction("runs", "readwrite");
      await Promise.all(runs.map((run) => tx.store.put(run)));
      await tx.done;
    },
    deleteRuns: async (ids) => {
      const tx = db.transaction("runs", "readwrite");
      await Promise.all(ids.map((id) => tx.store.delete(id)));
      await tx.done;
    },
    getSettings: async () => (await db.get("settings", SETTINGS_KEY)) ?? null,
    putSettings: async (settings) => {
      await db.put("settings", settings, SETTINGS_KEY);
    },
    getOutbox: () => db.getAll("outbox"),
    setOutbox: async (ids) => {
      const tx = db.transaction("outbox", "readwrite");
      await tx.store.clear();
      await Promise.all(ids.map((id) => tx.store.put(id, id)));
      await tx.done;
    },
    close: () => db.close(),
  };
}
