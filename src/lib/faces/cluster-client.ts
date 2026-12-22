import type { FaceCluster } from "./cluster";
import type { ClusterRequest, ClusterResponse } from "./cluster.worker";
import type { FaceRecord } from "./store";

/** Off-main-thread face clustering: one worker, only the latest run is awaited. */
export type FaceClusterSearch = {
  /**
   * Clusters these records. A run superseded by a newer one resolves with an
   * empty list so callers never await a stale request.
   */
  run: (records: readonly FaceRecord[]) => Promise<FaceCluster[]>;
  /** Terminates the worker and rejects pending work; later runs reject too. */
  dispose: () => void;
};

export type ClusterWorkerFactory = () => Worker;

type PendingRun = {
  requestId: number;
  resolve: (clusters: FaceCluster[]) => void;
  reject: (error: Error) => void;
};

const createBrowserWorker: ClusterWorkerFactory = () =>
  new Worker(new URL("./cluster.worker.ts", import.meta.url), { type: "module" });

/**
 * Holds the clustering worker: created on the first run and reused. The O(n²)
 * descriptor comparison happens off the main thread, so the library page keeps
 * rendering while people are grouped.
 */
export function createFaceClusterSearch(
  createWorker: ClusterWorkerFactory = createBrowserWorker,
): FaceClusterSearch {
  let worker: Worker | null = null;
  let pending: PendingRun | null = null;
  let counter = 0;
  let disposed = false;

  function settle(clusters: FaceCluster[]): void {
    const run = pending;

    if (run === null) {
      return;
    }

    pending = null;
    run.resolve(clusters);
  }

  function fail(message: string): void {
    const run = pending;
    pending = null;
    worker?.terminate();
    worker = null;
    run?.reject(new Error(message));
  }

  function onMessage(event: MessageEvent<ClusterResponse>): void {
    const run = pending;

    if (run === null || event.data.requestId !== run.requestId) {
      return;
    }

    pending = null;

    if ("error" in event.data) {
      // A data error is not a broken worker: keep it for the next run.
      run.reject(new Error(event.data.error));
      return;
    }

    run.resolve(event.data.clusters);
  }

  function ensureWorker(): Worker {
    if (worker === null) {
      const created = createWorker();
      created.onmessage = onMessage;
      created.onerror = (event) => fail(event.message || "Face cluster worker failed");
      created.onmessageerror = () => fail("Face cluster message could not be deserialized");
      worker = created;
    }

    return worker;
  }

  return {
    run(records) {
      if (disposed) {
        return Promise.reject(new Error("Face cluster search disposed"));
      }

      // The previous result no longer matches the visible records: resolve it
      // as stale instead of leaving its caller hanging.
      settle([]);

      counter += 1;
      const requestId = counter;
      const request: ClusterRequest = { requestId, records };

      return new Promise<FaceCluster[]>((resolve, reject) => {
        pending = { requestId, resolve, reject };

        try {
          // The constructor can throw (CSP, unsupported browser); keep it inside
          // the promise so callers always get a rejection, never a sync throw.
          ensureWorker().postMessage(request);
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
      run?.reject(new Error("Face cluster search disposed"));
    },
  };
}
