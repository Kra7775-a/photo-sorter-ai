import { beforeEach, describe, expect, test } from "bun:test";

import { createFaceClusterSearch } from "./cluster-client";
import type { ClusterRequest, ClusterResponse } from "./cluster.worker";
import type { FaceRecord } from "./store";

class FakeWorker {
  static instances: FakeWorker[] = [];

  onmessage: ((event: MessageEvent<ClusterResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;

  readonly posted: ClusterRequest[] = [];
  terminated = false;
  throwOnPost = false;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(message: ClusterRequest): void {
    if (this.throwOnPost) {
      throw new Error("clone failed");
    }

    this.posted.push(structuredClone(message));
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(response: ClusterResponse): void {
    this.onmessage?.({ data: response } as MessageEvent<ClusterResponse>);
  }

  fail(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }

  failMessage(): void {
    this.onmessageerror?.({} as MessageEvent);
  }
}

const record = (photoId: string, embedding: readonly number[] = [127, 0]): FaceRecord => ({
  photoId,
  runId: "run-1",
  faces: [{ box: { x: 0, y: 0, width: 10, height: 10 }, score: 0.9, embedding: [...embedding] }],
  createdAt: 1,
});

const latestWorker = (): FakeWorker => {
  const worker = FakeWorker.instances.at(-1);

  if (!worker) {
    throw new Error("createFaceClusterSearch() did not construct a worker");
  }

  return worker;
};

const searchWithFake = (
  factory: () => FakeWorker = () => new FakeWorker(),
): ReturnType<typeof createFaceClusterSearch> =>
  createFaceClusterSearch(() => factory() as unknown as Worker);

/** Awaits a rejection without `expect(...).rejects` (Bun types that matcher as synchronous). */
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
});

describe("createFaceClusterSearch", () => {
  test("creates the worker lazily and reuses it across runs", async () => {
    let created = 0;
    const search = searchWithFake(() => {
      created += 1;
      return new FakeWorker();
    });

    expect(created).toBe(0);

    const first = search.run([record("a")]);
    const worker = latestWorker();
    expect(created).toBe(1);

    worker.emit({ requestId: worker.posted[0].requestId, clusters: [] });
    await first;

    const second = search.run([record("b")]);
    worker.emit({ requestId: worker.posted[1].requestId, clusters: [] });
    await second;

    expect(created).toBe(1);
  });

  test("posts the records and resolves the clusters for the matching id", async () => {
    const search = searchWithFake();
    const promise = search.run([record("a", [127, 0, 5]), record("b")]);
    const worker = latestWorker();
    const request = worker.posted[0];

    expect(request.records.map(({ photoId }) => photoId)).toEqual(["a", "b"]);
    expect(request.records[0]?.faces[0]?.embedding).toEqual([127, 0, 5]);

    const clusters = [{ faces: [0], photoIds: ["a"] }];
    worker.emit({ requestId: request.requestId, clusters });

    expect(await promise).toEqual(clusters);
  });

  test("ignores responses with an unknown request id", async () => {
    const search = searchWithFake();
    const promise = search.run([record("a")]);
    const worker = latestWorker();
    let settled = false;
    void promise.then(() => {
      settled = true;
    });

    worker.emit({ requestId: 999, clusters: [] });
    await Bun.sleep(0);

    expect(settled).toBe(false);

    worker.emit({ requestId: worker.posted[0].requestId, clusters: [] });
    await promise;
  });

  test("latest request wins: the superseded run resolves stale and its response is ignored", async () => {
    const search = searchWithFake();
    const first = search.run([record("a"), record("b")]);
    const worker = latestWorker();
    const firstId = worker.posted[0].requestId;

    const second = search.run([record("a")]);
    const secondId = worker.posted[1].requestId;
    let secondSettled = false;
    void second.then(() => {
      secondSettled = true;
    });

    expect(await first).toEqual([]);

    worker.emit({ requestId: firstId, clusters: [{ faces: [0], photoIds: ["a"] }] });
    await Bun.sleep(0);
    expect(secondSettled).toBe(false);

    worker.emit({ requestId: secondId, clusters: [{ faces: [0], photoIds: ["a"] }] });
    expect(await second).toEqual([{ faces: [0], photoIds: ["a"] }]);
  });

  test("rejects an error response by request id and keeps the worker", async () => {
    const search = searchWithFake();
    const promise = search.run([record("a")]);
    const worker = latestWorker();

    worker.emit({ requestId: worker.posted[0].requestId, error: "bad records" });

    expect(await rejectionMessage(promise)).toBe("bad records");
    expect(worker.terminated).toBe(false);

    const next = search.run([record("b")]);
    worker.emit({ requestId: worker.posted[1].requestId, clusters: [] });
    await next;

    expect(FakeWorker.instances).toHaveLength(1);
  });

  test("rejects pending work and terminates the worker on dispose", async () => {
    const search = searchWithFake();
    const promise = search.run([record("a")]);

    search.dispose();
    // A second dispose is a no-op.
    search.dispose();

    expect(await rejectionMessage(promise)).toBe("Face cluster search disposed");
    expect(latestWorker().terminated).toBe(true);
  });

  test("rejects new runs after dispose", async () => {
    const search = searchWithFake();
    search.dispose();

    expect(await rejectionMessage(search.run([record("a")]))).toBe("Face cluster search disposed");
    expect(FakeWorker.instances).toHaveLength(0);
  });

  test("rejects pending work on a worker error and replaces the worker next run", async () => {
    const search = searchWithFake();
    const promise = search.run([record("a")]);

    latestWorker().fail("boom");

    expect(await rejectionMessage(promise)).toBe("boom");
    expect(latestWorker().terminated).toBe(true);

    const next = search.run([record("b")]);
    expect(FakeWorker.instances).toHaveLength(2);
    const worker = latestWorker();
    worker.emit({ requestId: worker.posted[0].requestId, clusters: [] });
    await next;
  });

  test("rejects pending work when the worker message cannot be deserialized", async () => {
    const search = searchWithFake();
    const promise = search.run([record("a")]);

    latestWorker().failMessage();

    expect(await rejectionMessage(promise)).toBe("Face cluster message could not be deserialized");
  });

  test("rejects when posting the request fails", async () => {
    const search = searchWithFake(() => {
      const worker = new FakeWorker();
      worker.throwOnPost = true;
      return worker;
    });

    expect(await rejectionMessage(search.run([record("a")]))).toBe("clone failed");
  });

  test("falls back to the browser Worker constructor by default", async () => {
    const nativeWorker = globalThis.Worker;
    globalThis.Worker = FakeWorker as unknown as typeof Worker;

    const search = createFaceClusterSearch();

    try {
      const promise = search.run([record("a")]);
      const worker = latestWorker();
      worker.emit({ requestId: worker.posted[0].requestId, clusters: [] });
      await promise;
    } finally {
      search.dispose();
      globalThis.Worker = nativeWorker;
    }
  });
});
