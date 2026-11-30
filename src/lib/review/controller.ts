import { buildReportCsv, type ReportRow } from "../archive/naming";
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

/**
 * Owns the local review queue for /review. It opens its own review store and
 * never creates a second AppController or calls the server.
 */
export function createReviewController(): ReviewController {
  let state = emptySnapshot();
  let runId: string | null = null;
  let storePromise: Promise<ReviewStore> | null = null;
  const listeners = new Set<() => void>();

  function publish(next: ReviewSnapshot): void {
    state = next;
    for (const listener of listeners) {
      listener();
    }
  }

  function getStore(): Promise<ReviewStore> {
    storePromise ??= openReviewStore();
    return storePromise;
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

    const updated = { ...existing, category };
    publish({ ...state, items: state.items.map((item) => (item.id === id ? updated : item)) });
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
