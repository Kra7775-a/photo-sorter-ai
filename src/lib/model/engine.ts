import type {
  ClassifyResult,
  LoadProgress,
  Prototypes,
  WorkerRequest,
  WorkerResponse,
} from "./protocol";

export type Engine = {
  prepare: () => Promise<void>;
  classify: (
    image: Blob,
    labels: string[],
    hints?: readonly string[],
    prototypes?: Prototypes,
  ) => Promise<ClassifyResult>;
  classifyBatch: (
    images: readonly Blob[],
    labels: string[],
    hints?: readonly string[],
    prototypes?: Prototypes,
  ) => Promise<ClassifyResult[]>;
  /** Optional so existing test doubles stay valid; `createEngine()` always provides it. */
  embedText?: (text: string) => Promise<number[]>;
  dispose: () => void;
};

/** The concrete engine returned by `createEngine()`. */
export type TextQueryEngine = Engine & { embedText: (text: string) => Promise<number[]> };

/** Keeps empty prototype sets out of the worker message. */
function withPrototypes(prototypes: Prototypes | undefined): { prototypes?: Prototypes } {
  return prototypes && Object.keys(prototypes).length > 0 ? { prototypes: { ...prototypes } } : {};
}

type PendingRequest<T> = { reject: (reason: Error) => void; resolve: (result: T) => void };

type Pending =
  | (PendingRequest<void> & { kind: "prepare" })
  | (PendingRequest<ClassifyResult> & { kind: "classify" })
  | (PendingRequest<ClassifyResult[]> & { kind: "batch" })
  | (PendingRequest<number[]> & { kind: "query" });

export type EngineOptions = {
  onProgress?: (progress: LoadProgress) => void;
};

/**
 * The worker owns the model, so the main bundle never sees transformers.js.
 * Requests are matched by id; progress events are global to the download.
 */
export function createEngine(options: EngineOptions = {}): TextQueryEngine {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const pending = new Map<string, Pending>();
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
    worker.terminate();
  }

  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const message = event.data;

    if (message.type === "progress") {
      if (!disposed) {
        options.onProgress?.(message.progress);
      }

      return;
    }

    const entry = pending.get(message.id);

    if (!entry) {
      return;
    }

    if (message.type === "error") {
      pending.delete(message.id);
      entry.reject(new Error(message.message));
      return;
    }

    if (message.type === "ready") {
      if (entry.kind === "prepare") {
        pending.delete(message.id);
        entry.resolve();
      }

      return;
    }

    if (message.type === "batch-result") {
      if (entry.kind === "batch") {
        pending.delete(message.id);
        entry.resolve(message.results);
      }

      return;
    }

    if (message.type === "query-vector") {
      if (entry.kind === "query") {
        pending.delete(message.id);
        entry.resolve(message.embedding);
      }

      return;
    }

    if (entry.kind === "classify") {
      pending.delete(message.id);
      entry.resolve({
        ms: message.ms,
        scores: message.scores,
        embedding: message.embedding,
      });
    }
  };

  worker.onerror = (event) => {
    fail(event.message || "AI worker failed");
  };

  worker.onmessageerror = () => {
    fail("AI worker message could not be deserialized");
  };

  return {
    prepare() {
      if (disposed) {
        return Promise.reject(new Error("AI engine is disposed"));
      }

      counter += 1;
      const id = `req-${counter}`;

      return new Promise<void>((resolve, reject) => {
        pending.set(id, { kind: "prepare", reject, resolve });

        const request: WorkerRequest = { type: "prepare", id };

        worker.postMessage(request);
      });
    },
    classify(image, labels, hints, prototypes) {
      if (disposed) {
        return Promise.reject(new Error("AI engine is disposed"));
      }

      counter += 1;
      const id = `req-${counter}`;

      return new Promise<ClassifyResult>((resolve, reject) => {
        pending.set(id, { kind: "classify", reject, resolve });

        const request: WorkerRequest = {
          type: "classify",
          id,
          image,
          labels,
          ...(hints && hints.length > 0 ? { hints: [...hints] } : {}),
          ...withPrototypes(prototypes),
        };

        worker.postMessage(request);
      });
    },
    classifyBatch(images, labels, hints, prototypes) {
      if (disposed) {
        return Promise.reject(new Error("AI engine is disposed"));
      }

      if (images.length === 0) {
        return Promise.resolve([]);
      }

      counter += 1;
      const id = `req-${counter}`;

      return new Promise<ClassifyResult[]>((resolve, reject) => {
        pending.set(id, { kind: "batch", reject, resolve });

        const request: WorkerRequest = {
          type: "classify-batch",
          id,
          images: [...images],
          labels,
          ...(hints && hints.length > 0 ? { hints: [...hints] } : {}),
          ...withPrototypes(prototypes),
        };

        worker.postMessage(request);
      });
    },
    embedText(text) {
      if (disposed) {
        return Promise.reject(new Error("AI engine is disposed"));
      }

      counter += 1;
      const id = `req-${counter}`;

      return new Promise<number[]>((resolve, reject) => {
        pending.set(id, { kind: "query", reject, resolve });

        const request: WorkerRequest = { type: "query", id, text };

        worker.postMessage(request);
      });
    },
    dispose() {
      if (disposed) {
        return;
      }

      disposed = true;
      rejectAll("AI engine disposed");
      worker.terminate();
    },
  };
}
