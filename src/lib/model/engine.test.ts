import { afterAll, beforeEach, describe, expect, test } from "bun:test";

import { createEngine } from "./engine";
import type {
  BatchResult,
  ClassifyResponse,
  LoadProgress,
  QueryVectorResponse,
  ReadyResponse,
  WorkerRequest,
  WorkerResponse,
} from "./protocol";

const NativeWorker = globalThis.Worker;
const IMAGE = new Blob(["not a real image"], { type: "image/jpeg" });
const LABELS = ["cat", "dog"];
const HINTS = ["a furry pet", "a canine companion"];
const EMBEDDING = [1, 0];
const QUERY_EMBEDDING = [0.6, 0.8];
const PROTOTYPES = { cat: [0, 1], dog: [1, 0] };

class FakeWorker {
  static instances: FakeWorker[] = [];

  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;

  readonly posted: WorkerRequest[] = [];
  terminated = false;
  terminateCalls = 0;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(message: WorkerRequest): void {
    this.posted.push(message);
  }

  terminate(): void {
    this.terminated = true;
    this.terminateCalls += 1;
  }

  emit(message: WorkerResponse): void {
    this.onmessage?.({ data: message } as MessageEvent<WorkerResponse>);
  }

  fail(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }

  failMessage(): void {
    this.onmessageerror?.({} as MessageEvent);
  }
}

function latestWorker(): FakeWorker {
  const worker = FakeWorker.instances.at(-1);

  if (!worker) {
    throw new Error("createEngine() did not construct a worker");
  }

  return worker;
}

/**
 * Awaits a rejection without `expect(...).rejects` (Bun types that matcher as
 * synchronous). The returned promise is created eagerly, so the rejection is
 * observed even when it happens before the assertion runs.
 */
async function rejectionMessage(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }

  throw new Error("Expected the promise to reject");
}

beforeEach(() => {
  FakeWorker.instances = [];
  globalThis.Worker = FakeWorker as unknown as typeof Worker;
});

afterAll(() => {
  globalThis.Worker = NativeWorker;
});

describe("createEngine", () => {
  test("resolves the request whose id comes back, ignoring stray ids", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const result = engine.classify(IMAGE, LABELS);
    const request = worker.posted[0];

    expect(request).toMatchObject({ type: "classify", image: IMAGE, labels: LABELS });

    const scores = [{ label: "cat", score: 0.9 }];
    const stray: ClassifyResponse = {
      type: "result",
      id: "stray",
      scores,
      ms: 1,
      embedding: [0, 1],
    };
    const response: ClassifyResponse = {
      type: "result",
      id: request.id,
      scores,
      ms: 42,
      embedding: EMBEDDING,
    };

    worker.emit(stray);
    worker.emit(response);

    expect(await result).toEqual({ scores, ms: 42, embedding: EMBEDDING });
  });

  test("prepare posts a prepare request and resolves on ready, ignoring stray ids", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const pending = engine.prepare();
    const request = worker.posted[0];

    expect(request).toEqual({ type: "prepare", id: "req-1" });

    const stray: ReadyResponse = { type: "ready", id: "stray" };
    const response: ReadyResponse = { type: "ready", id: request.id };

    let settled = false;
    void pending.then(() => {
      settled = true;
    });

    worker.emit(stray);
    await Bun.sleep(0);
    expect(settled).toBe(false);

    worker.emit(response);
    expect(await pending).toBeUndefined();
  });

  test("a ready response for a classify id leaves the classify request pending", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const classified = engine.classify(IMAGE, LABELS);
    const id = worker.posted[0].id;

    let settled = false;
    void classified.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );

    worker.emit({ type: "ready", id });
    await Bun.sleep(0);
    expect(settled).toBe(false);

    worker.emit({
      type: "result",
      id,
      scores: [{ label: "cat", score: 1 }],
      ms: 1,
      embedding: EMBEDDING,
    });
    expect(await classified).toMatchObject({ ms: 1 });
  });

  test("prepare rejects on an error response with its id", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const pending = rejectionMessage(engine.prepare());
    const id = worker.posted[0].id;

    worker.emit({ type: "error", id, message: "download failed" });

    expect(await pending).toBe("download failed");
  });

  describe("embedText", () => {
    test("posts a query and resolves on query-vector with the same id", async () => {
      const engine = createEngine();
      const worker = latestWorker();
      const pending = engine.embedText("sunset over the sea");
      const request = worker.posted[0];

      expect(request).toEqual({ type: "query", id: "req-1", text: "sunset over the sea" });

      let settled = false;
      void pending.then(() => {
        settled = true;
      });

      worker.emit({ type: "query-vector", id: "stray", embedding: [0, 1] });
      await Bun.sleep(0);
      expect(settled).toBe(false);

      const response: QueryVectorResponse = {
        type: "query-vector",
        id: request.id,
        embedding: QUERY_EMBEDDING,
      };

      worker.emit(response);
      expect(await pending).toEqual(QUERY_EMBEDDING);
    });

    test("rejects on an error response with its id", async () => {
      const engine = createEngine();
      const worker = latestWorker();
      const pending = rejectionMessage(engine.embedText("a dog"));
      const id = worker.posted[0].id;

      worker.emit({ type: "error", id: "stray", message: "other failure" });
      worker.emit({ type: "error", id, message: "text tower failed" });

      expect(await pending).toBe("text tower failed");
    });

    test("shares the id counter with classify", async () => {
      const engine = createEngine();
      const worker = latestWorker();
      const classified = engine.classify(IMAGE, LABELS);
      const query = engine.embedText("a cat");

      expect(worker.posted.map((entry) => entry.type)).toEqual(["classify", "query"]);
      expect(worker.posted[1].id).toBe("req-2");

      worker.emit({ type: "query-vector", id: worker.posted[1].id, embedding: QUERY_EMBEDDING });
      worker.emit({
        type: "result",
        id: worker.posted[0].id,
        scores: [],
        ms: 1,
        embedding: EMBEDDING,
      });

      expect(await query).toEqual(QUERY_EMBEDDING);
      expect(await classified).toMatchObject({ ms: 1 });
    });

    test("wrong-kind responses leave unrelated requests pending", async () => {
      const engine = createEngine();
      const worker = latestWorker();
      const classified = engine.classify(IMAGE, LABELS);
      const query = engine.embedText("a cat");
      const classifyId = worker.posted[0].id;
      const queryId = worker.posted[1].id;

      worker.emit({ type: "query-vector", id: classifyId, embedding: QUERY_EMBEDDING });
      worker.emit({ type: "result", id: queryId, scores: [], ms: 1, embedding: EMBEDDING });

      let querySettled = false;
      let classifySettled = false;
      void query.then(() => {
        querySettled = true;
      });
      void classified.then(() => {
        classifySettled = true;
      });
      await Bun.sleep(0);
      expect(querySettled).toBe(false);
      expect(classifySettled).toBe(false);

      worker.emit({ type: "query-vector", id: queryId, embedding: QUERY_EMBEDDING });
      worker.emit({
        type: "result",
        id: classifyId,
        scores: [],
        ms: 1,
        embedding: EMBEDDING,
      });

      expect(await query).toEqual(QUERY_EMBEDDING);
      expect(await classified).toMatchObject({ ms: 1 });
    });

    test("rejects after dispose without posting", async () => {
      const engine = createEngine();
      const worker = latestWorker();

      engine.dispose();

      expect(await rejectionMessage(engine.embedText("a cat"))).toBe("AI engine is disposed");
      expect(worker.posted).toEqual([]);
    });
  });

  test("prepare rejects after dispose without posting", async () => {
    const engine = createEngine();
    const worker = latestWorker();

    engine.dispose();

    expect(await rejectionMessage(engine.prepare())).toBe("AI engine is disposed");
    expect(worker.posted).toEqual([]);
  });

  test("classify forwards hints aligned with labels", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const pending = engine.classify(IMAGE, LABELS, HINTS);

    expect(worker.posted[0]).toMatchObject({
      type: "classify",
      labels: LABELS,
      hints: HINTS,
    });

    worker.emit({
      type: "result",
      id: worker.posted[0].id,
      scores: [],
      ms: 1,
      embedding: EMBEDDING,
    });
    await pending;
  });

  test("classifyBatch forwards hints aligned with labels", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const pending = engine.classifyBatch([IMAGE], LABELS, HINTS);

    expect(worker.posted[0]).toMatchObject({
      type: "classify-batch",
      labels: LABELS,
      hints: HINTS,
    });

    worker.emit({ type: "batch-result", id: worker.posted[0].id, results: [] });
    await pending;
  });

  test("classify forwards prototypes to the worker", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const pending = engine.classify(IMAGE, LABELS, HINTS, PROTOTYPES);

    expect(worker.posted[0]).toMatchObject({
      type: "classify",
      labels: LABELS,
      hints: HINTS,
      prototypes: PROTOTYPES,
    });

    worker.emit({
      type: "result",
      id: worker.posted[0].id,
      scores: [],
      ms: 1,
      embedding: EMBEDDING,
    });
    await pending;
  });

  test("classifyBatch forwards prototypes to the worker", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const pending = engine.classifyBatch([IMAGE], LABELS, HINTS, PROTOTYPES);

    expect(worker.posted[0]).toMatchObject({
      type: "classify-batch",
      labels: LABELS,
      hints: HINTS,
      prototypes: PROTOTYPES,
    });

    worker.emit({ type: "batch-result", id: worker.posted[0].id, results: [] });
    await pending;
  });

  test("wrong-kind classify and batch responses stay isolated", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const classified = engine.classify(IMAGE, LABELS, [], PROTOTYPES);
    const batch = engine.classifyBatch([IMAGE], LABELS, [], PROTOTYPES);
    const classifyId = worker.posted[0].id;
    const batchId = worker.posted[1].id;

    worker.emit({ type: "batch-result", id: classifyId, results: [] });
    worker.emit({
      type: "result",
      id: batchId,
      scores: [],
      ms: 1,
      embedding: EMBEDDING,
    });

    let classifySettled = false;
    let batchSettled = false;
    void classified.then(() => {
      classifySettled = true;
    });
    void batch.then(() => {
      batchSettled = true;
    });
    await Bun.sleep(0);
    expect(classifySettled).toBe(false);
    expect(batchSettled).toBe(false);

    worker.emit({ type: "batch-result", id: batchId, results: [] });
    worker.emit({
      type: "result",
      id: classifyId,
      scores: [],
      ms: 1,
      embedding: EMBEDDING,
    });

    expect(await batch).toEqual([]);
    expect(await classified).toMatchObject({ ms: 1 });
  });

  test("no hints or prototypes leave the worker request unchanged", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const pending = engine.classify(IMAGE, LABELS);
    const batch = engine.classifyBatch([IMAGE], LABELS);

    expect(worker.posted[0]).not.toHaveProperty("hints");
    expect(worker.posted[1]).not.toHaveProperty("hints");
    expect(worker.posted[0]).not.toHaveProperty("prototypes");
    expect(worker.posted[1]).not.toHaveProperty("prototypes");

    worker.emit({
      type: "result",
      id: worker.posted[0].id,
      scores: [],
      ms: 1,
      embedding: EMBEDDING,
    });
    worker.emit({ type: "batch-result", id: worker.posted[1].id, results: [] });
    await Promise.all([pending, batch]);
  });

  test("classifyBatch posts one batch request and resolves its results", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const second = new Blob(["second image"], { type: "image/jpeg" });
    const results = [
      { ms: 11, scores: [{ label: "cat", score: 0.9 }], embedding: [1, 0] },
      { ms: 12, scores: [{ label: "dog", score: 0.8 }], embedding: [0, 1] },
    ];
    const pending = engine.classifyBatch([IMAGE, second], LABELS);

    expect(worker.posted).toHaveLength(1);
    expect(worker.posted[0]).toMatchObject({
      type: "classify-batch",
      images: [IMAGE, second],
      labels: LABELS,
    });
    expect(typeof worker.posted[0].id).toBe("string");

    const response: BatchResult = {
      type: "batch-result",
      id: worker.posted[0].id,
      results,
    };

    worker.emit(response);

    const resolved = await pending;

    expect(resolved).toEqual(results);
    expect(resolved.map((entry) => entry.embedding)).toEqual([
      [1, 0],
      [0, 1],
    ]);
  });

  test("classifyBatch with no images resolves without posting", async () => {
    const engine = createEngine();
    const worker = latestWorker();

    expect(await engine.classifyBatch([], LABELS)).toEqual([]);
    expect(worker.posted).toEqual([]);
  });

  test("classifyBatch ignores stray ids until its batch-result arrives", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const first = engine.classifyBatch([IMAGE], LABELS);
    const firstId = worker.posted[0].id;
    const second = engine.classifyBatch([IMAGE], LABELS);
    const secondId = worker.posted[1].id;
    const firstResults = [{ ms: 1, scores: [{ label: "cat", score: 0.7 }], embedding: [1, 0] }];
    const secondResults = [{ ms: 2, scores: [{ label: "dog", score: 0.8 }], embedding: [0, 1] }];

    worker.emit({ type: "batch-result", id: "stray", results: firstResults });
    worker.emit({ type: "batch-result", id: secondId, results: secondResults });
    worker.emit({ type: "batch-result", id: firstId, results: firstResults });

    expect(await second).toEqual(secondResults);
    expect(await first).toEqual(firstResults);
  });

  test("classifyBatch rejects after dispose without posting", async () => {
    const engine = createEngine();
    const worker = latestWorker();

    engine.dispose();

    expect(await rejectionMessage(engine.classifyBatch([IMAGE], LABELS))).toBe(
      "AI engine is disposed",
    );
    expect(worker.posted).toEqual([]);
  });

  test("forwards download progress to the caller", () => {
    const progress: LoadProgress[] = [];
    createEngine({ onProgress: (next) => progress.push(next) });

    const worker = latestWorker();
    const first = { loaded: 1, total: 10 };
    const second = { loaded: 4, total: 10 };

    worker.emit({ type: "progress", progress: first });
    worker.emit({ type: "progress", progress: second });

    expect(progress).toEqual([first, second]);
  });

  test("rejects only the request that failed", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const failingMessage = rejectionMessage(engine.classify(IMAGE, LABELS));
    const failingId = worker.posted[0].id;

    const succeeding = engine.classify(IMAGE, LABELS);
    const succeedingId = worker.posted[1].id;
    const scores = [{ label: "dog", score: 0.8 }];

    worker.emit({ type: "error", id: failingId, message: "decode failed" });
    worker.emit({ type: "result", id: succeedingId, scores, ms: 5, embedding: EMBEDDING });

    expect(await failingMessage).toBe("decode failed");
    expect(await succeeding).toEqual({ scores, ms: 5, embedding: EMBEDDING });
  });

  test("dispose rejects pending work, terminates the worker and blocks new work", async () => {
    const progress: LoadProgress[] = [];
    const engine = createEngine({ onProgress: (next) => progress.push(next) });
    const worker = latestWorker();
    const pendingMessage = rejectionMessage(engine.classify(IMAGE, LABELS));

    engine.dispose();

    expect(worker.terminated).toBe(true);

    worker.emit({ type: "progress", progress: { loaded: 1, total: 1 } });

    expect(await pendingMessage).toBe("AI engine disposed");
    expect(progress).toEqual([]);
    expect(await rejectionMessage(engine.classify(IMAGE, LABELS))).toBe("AI engine is disposed");
  });

  test("dispose is idempotent", () => {
    const engine = createEngine();
    const worker = latestWorker();

    engine.dispose();
    engine.dispose();

    expect(worker.terminateCalls).toBe(1);
  });

  test("a worker crash rejects pending work and prevents further use", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const pendingMessage = rejectionMessage(engine.classify(IMAGE, LABELS));

    worker.fail("worker crashed");

    expect(await pendingMessage).toBe("worker crashed");
    expect(worker.terminated).toBe(true);
    expect(await rejectionMessage(engine.classify(IMAGE, LABELS))).toBe("AI engine is disposed");
  });

  test("an undeserializable worker message also fails the engine", async () => {
    const engine = createEngine();
    const worker = latestWorker();
    const pendingMessage = rejectionMessage(engine.classify(IMAGE, LABELS));

    worker.failMessage();

    expect(await pendingMessage).toBe("AI worker message could not be deserialized");
    expect(await rejectionMessage(engine.classify(IMAGE, LABELS))).toBe("AI engine is disposed");
  });
});
