import { openDB, type DBSchema, type IDBPDatabase } from "idb";

export const DB_NAME = "photo-sorter-sync";
export const DB_VERSION = 6;

/**
 * Creates the full v6 schema regardless of which slice opens the database first.
 * Every store is guarded so repeated opens from different slices stay idempotent
 * and an older database upgrades without losing existing data.
 */
function upgradeSchema(database: IDBDatabase, transaction: IDBTransaction): void {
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
  if (!database.objectStoreNames.contains("photoIndex")) {
    const photoIndex = database.createObjectStore("photoIndex", { keyPath: "id" });
    photoIndex.createIndex("byRun", "runId");
  }
  if (!database.objectStoreNames.contains("faces")) {
    const faces = database.createObjectStore("faces", { keyPath: "photoId" });
    faces.createIndex("byRun", "runId");
  }
  if (!database.objectStoreNames.contains("people")) {
    database.createObjectStore("people", { keyPath: "id" });
  }
  // Indexes must be added outside the store guard: a v4 database already has photoIndex.
  const photoIndex = transaction.objectStore("photoIndex");
  if (!photoIndex.indexNames.contains("byArchivedName")) {
    photoIndex.createIndex("byArchivedName", "archivedName");
  }
}

/** Opens the shared local database with the slice-specific value types supplied by the caller. */
export function openLocalDb<Schema extends DBSchema = DBSchema>(): Promise<IDBPDatabase<Schema>> {
  return openDB<Schema>(DB_NAME, DB_VERSION, {
    // idb narrows store names to Schema; the bootstrap itself is schema-agnostic.
    upgrade: (database, _oldVersion, _newVersion, transaction) =>
      upgradeSchema(database as unknown as IDBDatabase, transaction as unknown as IDBTransaction),
  });
}
