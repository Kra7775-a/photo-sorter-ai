import type { FaceBox, FaceRequest, FaceResponse } from "./worker";

export type FaceWorker = {
  /** Detects faces in one image; rejects if the worker fails or is disposed. */
  detect: (image: Blob) => Promise<FaceBox[]>;
  /** Terminates the worker and rejects pending work; later calls reject too. */
  dispose: () => void;
};

export type FaceWorkerFactory = () => Worker;

type PendingDetection = {
  resolve: (faces: FaceBox[]) => void;
  reject: (error: Error) => void;
};

const createBrowserWorker: FaceWorkerFactory = () =>
  new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });

/**
 * Holds the Human face worker: it is created on the first detection and reused.
 * Requests and responses are matched by id, so out-of-order messages are safe.
 */
export function createFaceWorker(
  createWorker: FaceWorkerFactory = createBrowserWorker,
): FaceWorker {
  let worker: Worker | null = null;
  const pending = new Map<string, PendingDetection>();
  let counter = 0;
  let disposed = false;

  function rejectAll(message: string): void {
    for (const entry of pending.values()) {
      entry.reject(new Error(message));
    }

    pending.clear();
  }

  function fail(message: string): void {
    disposed = true;
    rejectAll(message);
    worker?.terminate();
    worker = null;
  }

  function onMessage(event: MessageEvent<FaceResponse>): void {
    const message = event.data;
    const entry = pending.get(message.id);

    if (!entry) {
      return;
    }

    pending.delete(message.id);

    if (message.type === "error") {
      entry.reject(new Error(message.message));
      return;
    }

    entry.resolve(message.faces);
  }

  function ensureWorker(): Worker {
    if (worker === null) {
      const created = createWorker();
      created.onmessage = onMessage;
      created.onerror = (event) => fail(event.message || "Face worker failed");
      created.onmessageerror = () => fail("Face worker message could not be deserialized");
      worker = created;
    }

    return worker;
  }

  return {
    detect(image) {
      if (disposed) {
        return Promise.reject(new Error("Face worker is disposed"));
      }

      counter += 1;
      const id = `face-${counter}`;
      const request: FaceRequest = { type: "detect", id, image };

      return new Promise<FaceBox[]>((resolve, reject) => {
        pending.set(id, { resolve, reject });

        try {
          // The constructor can throw (CSP, unsupported browser); keep it inside
          // the promise so callers always get a rejection, never a sync throw.
          ensureWorker().postMessage(request);
        } catch (error) {
          pending.delete(id);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },
    dispose() {
      if (disposed) {
        return;
      }

      disposed = true;
      rejectAll("Face worker disposed");
      worker?.terminate();
      worker = null;
    },
  };
}
