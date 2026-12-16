import { hintsForLabels } from "../categories/hints";
import { categoryPrototypes } from "../categories/prototypes";
import type { CategoryStore } from "../categories/types";
import { allIndexedPhotos as readAllIndexedPhotos } from "../library/store";
import type { IndexedPhoto } from "../library/types";
import type { Prototypes } from "../model/protocol";

type CategorySource = Pick<CategoryStore, "all" | "corrections" | "close">;

/**
 * Reads the local hints and builds class prototypes in one short-lived store
 * connection. Index failures are best effort: a missing index must not block sorting.
 */
export async function loadCategoryContext(
  openStore: () => Promise<CategorySource>,
  labels: readonly string[],
  readPhotos: (() => Promise<IndexedPhoto[]>) | undefined = readAllIndexedPhotos,
): Promise<{ hints: string[]; prototypes: Prototypes }> {
  const [photos, store] = await Promise.all([readPhotos().catch(() => []), openStore()]);

  try {
    const [profiles, corrections] = await Promise.all([store.all(), store.corrections()]);

    return {
      hints: hintsForLabels(profiles, labels),
      prototypes: categoryPrototypes(photos, corrections),
    };
  } finally {
    store.close();
  }
}
