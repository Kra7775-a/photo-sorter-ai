import type { DBSchema, IDBPDatabase } from "idb";

import { openLocalDb } from "../db";
import type { IndexedPhoto, PhotoDb } from "./types";

type PhotoIndexDb = DBSchema & {
  photoIndex: {
    key: string;
    value: IndexedPhoto;
    indexes: { byRun: string; byArchivedName: string };
  };
};

/** Opens the shared local database for the photo index; no server calls. */
export function openPhotoIndex(): Promise<IDBPDatabase<PhotoDb>> {
  return openLocalDb<PhotoDb>();
}

/** Writes a bounded batch of photos in one readwrite transaction. */
export async function putIndexedPhotos(records: readonly IndexedPhoto[]): Promise<void> {
  const db = await openPhotoIndex();
  try {
    const tx = db.transaction("photoIndex", "readwrite");
    await Promise.all(records.map((record) => tx.store.put(record)));
    await tx.done;
  } finally {
    db.close();
  }
}

/**
 * Updates the final category of every indexed photo with this archived name.
 * Uses the byArchivedName index so unrelated runs stay untouched.
 */
export async function updateIndexedCategory(
  archivedName: string,
  category: string | null,
): Promise<void> {
  const db = await openLocalDb<PhotoIndexDb>();
  try {
    const tx = db.transaction("photoIndex", "readwrite");
    const matches = await tx.store.index("byArchivedName").getAll(archivedName);
    await Promise.all(matches.map((record) => tx.store.put({ ...record, category })));
    await tx.done;
  } finally {
    db.close();
  }
}

/** Returns every locally indexed photo. */
export async function allIndexedPhotos(): Promise<IndexedPhoto[]> {
  const db = await openPhotoIndex();
  try {
    return await db.getAll("photoIndex");
  } finally {
    db.close();
  }
}
