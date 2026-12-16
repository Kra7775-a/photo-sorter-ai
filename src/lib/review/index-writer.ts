import type { DBSchema } from "idb";

import { openLocalDb } from "../db";

type IndexCategoryDb = DBSchema & {
  photoIndex: {
    key: string;
    value: { id: string; archivedName: string; category: string | null };
    indexes: { byArchivedName: string };
  };
};

/**
 * Review cannot import the library slice, so the default index writer lives here
 * and mirrors library/store.ts against the same shared database and index.
 */
export async function updateIndexedCategory(
  archivedName: string,
  category: string | null,
): Promise<void> {
  const db = await openLocalDb<IndexCategoryDb>();
  try {
    const tx = db.transaction("photoIndex", "readwrite");
    const matches = await tx.store.index("byArchivedName").getAll(archivedName);
    await Promise.all(matches.map((record) => tx.store.put({ ...record, category })));
    await tx.done;
  } finally {
    db.close();
  }
}
