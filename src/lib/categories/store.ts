import { openDB, type DBSchema } from "idb";

import type { CategoryProfile, CategoryStore, Correction } from "./types";

const DB_NAME = "photo-sorter-sync";
const DB_VERSION = 3;

type CategoryDb = DBSchema & {
  runs: { key: string; value: unknown };
  settings: { key: string; value: unknown };
  outbox: { key: string; value: unknown };
  reviewItems: { key: string; value: unknown; indexes: { byRun: string } };
  reviewArchives: { key: string; value: unknown };
  categories: { key: string; value: CategoryProfile };
  corrections: { key: string; value: Correction; indexes: { byRun: string } };
};

/** Opens the shared local database; no server calls and no photos leave the device. */
export async function openCategoryStore(): Promise<CategoryStore> {
  const db = await openDB<CategoryDb>(DB_NAME, DB_VERSION, {
    upgrade(database) {
      // All three stores share one database, so every upgrade is idempotent and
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
    all: () => db.getAll("categories"),
    put: async (profile) => {
      await db.put("categories", profile);
    },
    rename: async (oldLabel, newLabel) => {
      const profile = await db.get("categories", oldLabel);
      if (!profile) {
        return;
      }

      const tx = db.transaction(["categories", "corrections"], "readwrite");
      const categories = tx.objectStore("categories");
      const corrections = tx.objectStore("corrections");
      await categories.delete(oldLabel);
      await categories.put({ ...profile, label: newLabel });

      const records = await corrections.getAll();
      await Promise.all(
        records.map((record) => {
          const from = record.from === oldLabel ? newLabel : record.from;
          const to = record.to === oldLabel ? newLabel : record.to;
          return from === record.from && to === record.to
            ? Promise.resolve()
            : corrections.put({ ...record, from, to });
        }),
      );
      await tx.done;
    },
    remove: (label) => db.delete("categories", label),
    record: async (entry) => {
      await db.put("corrections", entry);
    },
    addExample: async (label, itemId) => {
      const profile = await db.get("categories", label);
      const exampleIds = profile?.exampleIds ?? [];
      if (exampleIds.includes(itemId)) {
        return;
      }
      await db.put("categories", {
        label,
        hint: profile?.hint ?? "",
        updatedAt: profile?.updatedAt ?? Date.now(),
        exampleIds: [...exampleIds, itemId],
      });
    },
    corrections: () => db.getAll("corrections"),
    deleteCorrections: async (runId) => {
      const tx = db.transaction("corrections", "readwrite");
      const keys = await tx.store.index("byRun").getAllKeys(runId);
      await Promise.all(keys.map((key) => tx.store.delete(key)));
      await tx.done;
    },
    close: () => db.close(),
  };
}
