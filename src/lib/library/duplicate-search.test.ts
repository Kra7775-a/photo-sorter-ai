import { beforeEach, describe, expect, test } from "bun:test";

import { createDuplicateSearch } from "./duplicate-search";
import type { DuplicateRequest, DuplicateResponse } from "./duplicates.worker";
import type { IndexedPhoto } from "./types";

class FakeWorker {
  static instances: FakeWorker[] = [];

  onmessage: ((event: MessageEvent<DuplicateResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;

  readonly posted: DuplicateRequest[] = [];
  readonly transferSizes: number[][] = [];
  terminated = false;
  throwOnPost = false;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(message: DuplicateRequest, transfer: Transferable[]): void {
    if (this.throwOnPost) {
      throw new Error("clone failed");
    }

    this.transferSizes.push(
      transfer.map((item) => (item instanceof ArrayBuffer ? item.byteLength : -1)),
    );
    // Simulate the browser: a real postMessage detaches every transferred buffer.
    this.posted.push(structuredClone(message, { transfer }));
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(response: DuplicateResponse): void {
    this.onmessage?.({ data: response } as MessageEvent<DuplicateResponse>);
  }

  fail(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }

  failMessage(): void {
    this.onmessageerror?.({} as MessageEvent);
  }
}

const photo = (id: string, embedding: readonly number[] = [127, 0]): IndexedPhoto => ({
  id,
  runId: "run-1",
  source: `${id}.jpg`,
  archivedName: `nature/${id}.jpg`,
  category: "nature",
  status: "sorted",
  score: 0.9,
  embedding: Int8Array.from(embedding),
  createdAt: 1,
});

const latestWorker = (): FakeWorker => {
  const worker = FakeWorker.instances.at(-1);

  if (!worker) {
    throw new Error("createDuplicateSearch() did not construct a worker");
  }

  return worker;
};

const searchWithFake = (
  factory: () => FakeWorker = () => new FakeWorker(),
): ReturnType<typeof createDuplicateSearch> =>
  createDuplicateSearch(() => factory() as unknown as Worker);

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

describe("createDuplicateSearch", () => {
  test("creates the worker lazily and reuses it across runs", async () => {
    let created = 0;
    const search = searchWithFake(() => {
      created += 1;
      return new FakeWorker();
    });

    expect(created).toBe(0);

    const first = search.run([photo("a")]);
    const worker = latestWorker();
    expect(created).toBe(1);

    worker.emit({ requestId: worker.posted[0].requestId, groups: [] });
    await first;

    const second = search.run([photo("b")]);
    worker.emit({ requestId: worker.posted[1].requestId, groups: [] });
    await second;

    expect(created).toBe(1);
  });

  test("copies each embedding into a transferred buffer, leaving the photo intact", async () => {
    const search = searchWithFake();
    const record = photo("a", [127, 0, 5]);
    const promise = search.run([record]);
    const worker = latestWorker();
    const request = worker.posted[0];
    const sent = request.entries[0];

    expect(sent.id).toBe("a");
    expect(sent.archivedName).toBe("nature/a.jpg");
    expect([...new Int8Array(sent.embedding)]).toEqual([127, 0, 5]);
    expect(worker.transferSizes).toEqual([[3]]);
    // The fake detached the transferred buffer: the indexed photo must still be readable.
    expect([...record.embedding]).toEqual([127, 0, 5]);

    worker.emit({ requestId: request.requestId, groups: [] });
    await promise;
  });

  test("resolves the duplicate map returned by the worker", async () => {
    const search = searchWithFake();
    const promise = search.run([photo("a"), photo("b")]);
    const worker = latestWorker();

    worker.emit({
      requestId: worker.posted[0].requestId,
      groups: [
        ["b", "a"],
        ["c", "a"],
      ],
    });

    expect(await promise).toEqual(
      new Map([
        ["b", "a"],
        ["c", "a"],
      ]),
    );
  });

  test("ignores responses with an unknown request id", async () => {
    const search = searchWithFake();
    const promise = search.run([photo("a")]);
    const worker = latestWorker();
    let settled = false;
    void promise.then(() => {
      settled = true;
    });

    worker.emit({ requestId: 999, groups: [["stray", "original"]] });
    await Bun.sleep(0);

    expect(settled).toBe(false);

    worker.emit({ requestId: worker.posted[0].requestId, groups: [] });
    await promise;
  });

  test("latest request wins: the superseded run resolves stale and its response is ignored", async () => {
    const search = searchWithFake();
    const first = search.run([photo("a"), photo("b")]);
    const worker = latestWorker();
    const firstId = worker.posted[0].requestId;

    const second = search.run([photo("a")]);
    const secondId = worker.posted[1].requestId;
    let secondSettled = false;
    void second.then(() => {
      secondSettled = true;
    });

    expect(await first).toEqual(new Map());

    worker.emit({ requestId: firstId, groups: [["b", "a"]] });
    await Bun.sleep(0);
    expect(secondSettled).toBe(false);

    worker.emit({ requestId: secondId, groups: [["c", "a"]] });
    expect(await second).toEqual(new Map([["c", "a"]]));
  });

  test("rejects pending work and terminates the worker on dispose", async () => {
    const search = searchWithFake();
    const promise = search.run([photo("a")]);

    search.dispose();
    // A second dispose is a no-op.
    search.dispose();

    expect(await rejectionMessage(promise)).toBe("Duplicate search disposed");
    expect(latestWorker().terminated).toBe(true);
  });

  test("rejects new runs after dispose", async () => {
    const search = searchWithFake();
    search.dispose();

    expect(await rejectionMessage(search.run([photo("a")]))).toBe("Duplicate search disposed");
    expect(FakeWorker.instances).toHaveLength(0);
  });

  test("rejects pending work on a worker error and replaces the worker next run", async () => {
    const search = searchWithFake();
    const promise = search.run([photo("a")]);

    latestWorker().fail("boom");

    expect(await rejectionMessage(promise)).toBe("boom");
    expect(latestWorker().terminated).toBe(true);

    const next = search.run([photo("b")]);
    expect(FakeWorker.instances).toHaveLength(2);
    const worker = latestWorker();
    worker.emit({ requestId: worker.posted[0].requestId, groups: [] });
    await next;
  });

  test("rejects pending work when the worker message cannot be deserialized", async () => {
    const search = searchWithFake();
    const promise = search.run([photo("a")]);

    latestWorker().failMessage();

    expect(await rejectionMessage(promise)).toBe(
      "Duplicate search message could not be deserialized",
    );
  });

  test("rejects when posting the request fails", async () => {
    const search = searchWithFake(() => {
      const worker = new FakeWorker();
      worker.throwOnPost = true;
      return worker;
    });

    expect(await rejectionMessage(search.run([photo("a")]))).toBe("clone failed");
  });

  test("falls back to the browser Worker constructor by default", async () => {
    const nativeWorker = globalThis.Worker;
    globalThis.Worker = FakeWorker as unknown as typeof Worker;

    const search = createDuplicateSearch();

    try {
      const promise = search.run([photo("a")]);
      const worker = latestWorker();
      worker.emit({ requestId: worker.posted[0].requestId, groups: [] });
      await promise;
    } finally {
      search.dispose();
      globalThis.Worker = nativeWorker;
    }
  });
});
