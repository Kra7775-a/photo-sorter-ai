import { openDB, type DBSchema } from "idb";

import { buildReportCsv, type ReportRow } from "../archive/naming";
import { DB_NAME, DB_VERSION } from "../db";
import { updateIndexedCategory as updateIndexedCategoryInDb } from "./index-writer";
import { reviewArchive } from "./rebuild";
import { openReviewStore, type ReviewStore } from "./store";
import type { ReviewItem } from "./types";

export type ReviewSnapshot = {
  items: ReviewItem[];
  total: number;
  page: number;
  busy: boolean;
  error: string | null;
  archiveReady: boolean;
};

export type ReviewController = {
  load(): Promise<void>;
  setCategory(id: string, category: string | null): void;
  saveOnly(): Promise<void>;
  rebuild(): Promise<Blob>;
  clear(): Promise<void>;
  subscribe(listener: () => void): () => void;
  snapshot(): ReviewSnapshot;
};

type CorrectionRecord = {
  id: string;
  runId: string;
  source: string;
  archivedName: string;
  from: string;
  to: string;
  at: number;
};

/** The small part of CategoryStore the review slice needs, injected in tests. */
type CategoryWriter = {
  record(entry: CorrectionRecord): Promise<void>;
  addExample(label: string, itemId: string): Promise<void>;
  deleteCorrections(runId: string): Promise<void>;
  close(): void;
};

export type ReviewControllerDeps = {
  openReviewStore?: () => Promise<ReviewStore>;
  openCategoryStore?: () => Promise<CategoryWriter>;
  updateIndexedCategory?: (archivedName: string, category: string | null) => Promise<void>;
  now?: () => number;
  uuid?: () => string;
};

type CategoryDb = DBSchema & {
  categories: {
    key: string;
    value: { label: string; hint: string; exampleIds: string[]; updatedAt: number };
  };
  corrections: { key: string; value: CorrectionRecord; indexes: { byRun: string } };
};

const emptySnapshot = (): ReviewSnapshot => ({
  items: [],
  total: 0,
  page: 1,
  busy: false,
  error: null,
  archiveReady: false,
});

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Opens a local writer on the shared v3 database, created by the review store. */
async function openLocalCategoryWriter(): Promise<CategoryWriter> {
  const db = await openDB<CategoryDb>(DB_NAME, DB_VERSION);

  return {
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
    deleteCorrections: async (runId) => {
      const tx = db.transaction("corrections", "readwrite");
      const keys = await tx.store.index("byRun").getAllKeys(runId);
      await Promise.all(keys.map((key) => tx.store.delete(key)));
      await tx.done;
    },
    close: () => db.close(),
  };
}

/**
 * Owns the local review queue for /review. It opens its own review store and
 * never creates a second AppController or calls the server.
 */
export function createReviewController(deps: ReviewControllerDeps = {}): ReviewController {
  let state = emptySnapshot();
  let runId: string | null = null;
  let storePromise: Promise<ReviewStore> | null = null;
  let categoryPromise: Promise<CategoryWriter> | null = null;
  const listeners = new Set<() => void>();

  function publish(next: ReviewSnapshot): void {
    state = next;
    for (const listener of listeners) {
      listener();
    }
  }

  function getStore(): Promise<ReviewStore> {
    storePromise ??= (deps.openReviewStore ?? openReviewStore)();
    return storePromise;
  }

  function getCategoryStore(): Promise<CategoryWriter> {
    // The review store's upgrade creates the shared v3 schema before we write.
    categoryPromise ??= getStore().then(() =>
      deps.openCategoryStore ? deps.openCategoryStore() : openLocalCategoryWriter(),
    );
    return categoryPromise;
  }

  async function recordCorrection(item: ReviewItem, from: string, to: string): Promise<void> {
    try {
      const store = await getCategoryStore();
      await store.record({
        id: deps.uuid?.() ?? crypto.randomUUID(),
        runId: item.runId,
        source: item.source,
        archivedName: item.archivedName,
        from,
        to,
        at: deps.now?.() ?? Date.now(),
      });
      await store.addExample(to, item.id);
    } catch (error) {
      publish({ ...state, error: messageOf(error) });
    }
  }

  async function persist(item: ReviewItem): Promise<void> {
    // A failed background write must not interrupt the user's next click.
    try {
      const store = await getStore();
      await store.setCategory(item.id, item.category);
    } catch (error) {
      publish({ ...state, error: messageOf(error) });
    }
  }

  async function load(): Promise<void> {
    publish({ ...state, busy: true, error: null });
    try {
      const store = await getStore();
      const latest = await store.getLatestPendingRunId();
      const items = latest === null ? [] : await store.getPending(latest);
      const archive = latest === null ? null : await store.getArchive(latest);
      runId = latest;
      publish({
        items,
        total: items.length,
        page: 1,
        busy: false,
        error: null,
        archiveReady: archive !== null,
      });
    } catch (error) {
      runId = null;
      publish({ ...emptySnapshot(), error: messageOf(error) });
    }
  }

  function setCategory(id: string, category: string | null): void {
    const existing = state.items.find((item) => item.id === id);

    if (existing === undefined || existing.category === category) {
      return;
    }

    const from = existing.category ?? existing.candidate;
    if (category !== null && from !== category) {
      void recordCorrection(existing, from, category);
    }

    const updated = { ...existing, category };
    publish({ ...state, items: state.items.map((item) => (item.id === id ? updated : item)) });
    // Index updates are best effort: a storage failure never changes the decision.
    void (deps.updateIndexedCategory ?? updateIndexedCategoryInDb)(
      updated.archivedName,
      category,
    ).catch(() => undefined);
    void persist(updated);
  }

  async function saveOnly(): Promise<void> {
    publish({ ...state, busy: true, error: null });
    try {
      const store = await getStore();
      for (const item of state.items) {
        await store.setCategory(item.id, item.category);
      }
      publish({ ...state, busy: false, error: null });
    } catch (error) {
      publish({ ...state, busy: false, error: messageOf(error) });
      throw error;
    }
  }

  async function rebuild(): Promise<Blob> {
    const currentRun = runId;

    if (currentRun === null || !state.archiveReady) {
      throw new Error("The stored archive is no longer available.");
    }

    publish({ ...state, busy: true, error: null });
    try {
      const store = await getStore();
      const archive = await store.getArchive(currentRun);

      if (archive === null) {
        throw new Error("The stored archive is no longer available.");
      }

      for (const item of state.items) {
        await store.setCategory(item.id, item.category);
      }
      const blob = await reviewArchive(archive, state.items);
      publish({ ...state, busy: false, error: null });
      return blob;
    } catch (error) {
      publish({ ...state, busy: false, error: messageOf(error) });
      throw error;
    }
  }

  async function clear(): Promise<void> {
    const currentRun = runId;
    publish({ ...state, busy: true, error: null });

    try {
      if (currentRun !== null) {
        const store = await getStore();
        await store.clearRun(currentRun);
        const categories = await getCategoryStore();
        await categories.deleteCorrections(currentRun);
      }
      runId = null;
      publish(emptySnapshot());
    } catch (error) {
      publish({ ...state, busy: false, error: messageOf(error) });
      throw error;
    }
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function snapshot(): ReviewSnapshot {
    return { ...state, items: [...state.items] };
  }

  return { load, setCategory, saveOnly, rebuild, clear, subscribe, snapshot };
}

/** Review decisions as a report.csv-shaped download, without the other rows. */
export function reviewReportCsv(items: readonly ReviewItem[]): string {
  const rows: ReportRow[] = items.map((item) => ({
    source: item.source,
    archivedName: item.archivedName,
    category: item.category ?? "review",
    score: item.score,
    margin: item.margin,
    candidate: item.candidate,
    runnerUp: item.runnerUp,
    status: item.category === null ? "review" : "sorted",
    error: "",
  }));

  return buildReportCsv(rows);
}
