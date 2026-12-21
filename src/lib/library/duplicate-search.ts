import type { DuplicateRequest, DuplicateResponse } from "./duplicates.worker";
import type { IndexedPhoto } from "./types";

export type DuplicateSearch = {
  /**
   * Resolves duplicate id → original id for these photos. A run superseded by a
   * newer one resolves with an empty map so callers never await a stale request.
   */
  run: (photos: readonly IndexedPhoto[]) => Promise<Map<string, string>>;
  /** Terminates the worker and rejects pending work; later runs reject too. */
  dispose: () => void;
};

export type DuplicateWorkerFactory = () => Worker;

type PendingRun = {
  requestId: number;
  resolve: (duplicates: Map<string, string>) => void;
  reject: (error: Error) => void;
};

const createBrowserWorker: DuplicateWorkerFactory = () =>
  new Worker(new URL("./duplicates.worker.ts", import.meta.url), { type: "module" });

/**
 * Off-main-thread duplicate detection: the O(n²) comparison runs in a module
 * worker while the page keeps rendering. The worker is created on the first run
 * and reused; only the latest request is awaited.
 */
export function createDuplicateSearch(
  createWorker: DuplicateWorkerFactory = createBrowserWorker,
): DuplicateSearch {
  let worker: Worker | null = null;
  let pending: PendingRun | null = null;
  let counter = 0;
  let disposed = false;

  function settle(duplicates: Map<string, string>): void {
    const run = pending;

    if (run === null) {
      return;
    }

    pending = null;
    run.resolve(duplicates);
  }

  function fail(message: string): void {
    const run = pending;
    pending = null;
    worker?.terminate();
    worker = null;
    run?.reject(new Error(message));
  }

  function onMessage(event: MessageEvent<DuplicateResponse>): void {
    if (pending === null || event.data.requestId !== pending.requestId) {
      return;
    }

    settle(new Map(event.data.groups));
  }

  function ensureWorker(): Worker {
    if (worker === null) {
      const created = createWorker();
      created.onmessage = onMessage;
      created.onerror = (event) => fail(event.message || "Duplicate search worker failed");
      created.onmessageerror = () => fail("Duplicate search message could not be deserialized");
      worker = created;
    }

    return worker;
  }

  return {
    run(photos) {
      if (disposed) {
        return Promise.reject(new Error("Duplicate search disposed"));
      }

      // The previous result no longer matches the visible records: resolve it
      // as stale instead of leaving its caller hanging.
      settle(new Map());

      counter += 1;
      const requestId = counter;
      const entries = photos.map((photo) => {
        const copy = new Int8Array(photo.embedding.length);
        copy.set(photo.embedding);

        return { id: photo.id, archivedName: photo.archivedName, embedding: copy.buffer };
      });
      const request: DuplicateRequest = { requestId, entries };

      return new Promise<Map<string, string>>((resolve, reject) => {
        pending = { requestId, resolve, reject };

        try {
          // The constructor can throw (CSP, unsupported browser); keep it inside
          // the promise so callers always get a rejection, never a sync throw.
          ensureWorker().postMessage(
            request,
            entries.map((entry) => entry.embedding),
          );
        } catch (error) {
          pending = null;
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },
    dispose() {
      if (disposed) {
        return;
      }

      disposed = true;
      const run = pending;
      pending = null;
      worker?.terminate();
      worker = null;
      run?.reject(new Error("Duplicate search disposed"));
    },
  };
}
