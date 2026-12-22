import { beforeEach, describe, expect, test } from "bun:test";

import { createFaceWorker } from "./client";
import type { FaceBox, FaceRequest, FaceResponse } from "./worker";

const IMAGE = new Blob(["not a real image"], { type: "image/jpeg" });
const FACE: FaceBox = {
  box: { x: 10, y: 20, width: 30, height: 40 },
  score: 0.9,
  embedding: [0.1, 0.2, 0.3],
};

class FakeWorker {
  static instances: FakeWorker[] = [];

  onmessage: ((event: MessageEvent<FaceResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;

  readonly posted: FaceRequest[] = [];
  terminated = false;
  terminateCalls = 0;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(message: FaceRequest): void {
    this.posted.push(message);
  }

  terminate(): void {
    this.terminated = true;
    this.terminateCalls += 1;
  }

  emit(message: FaceResponse): void {
    this.onmessage?.({ data: message } as MessageEvent<FaceResponse>);
  }

  fail(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }
}

function createWorker(): Worker {
  return new FakeWorker() as unknown as Worker;
}

function latestWorker(): FakeWorker {
  const worker = FakeWorker.instances.at(-1);

  if (!worker) {
    throw new Error("createFaceWorker() did not construct a worker");
  }

  return worker;
}

/**
 * Awaits a rejection without `expect(...).rejects` (Bun types that matcher as
 * synchronous). The promise is created eagerly so the rejection is observed.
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
});

describe("createFaceWorker", () => {
  test("creates the worker lazily and reuses it", async () => {
    const faces = createFaceWorker(createWorker);

    expect(FakeWorker.instances).toHaveLength(0);

    const first = faces.detect(IMAGE);
    const second = faces.detect(IMAGE);

    expect(FakeWorker.instances).toHaveLength(1);

    const worker = latestWorker();
    worker.emit({ type: "faces", id: worker.posted[0].id, faces: [FACE] });
    worker.emit({ type: "faces", id: worker.posted[1].id, faces: [] });

    expect(await first).toEqual([FACE]);
    expect(await second).toEqual([]);
  });

  test("matches the response to its request by id and ignores stray ids", async () => {
    const faces = createFaceWorker(createWorker);
    const pending = faces.detect(IMAGE);
    const worker = latestWorker();
    const request = worker.posted[0];

    expect(request).toEqual({ type: "detect", id: "face-1", image: IMAGE });

    let settled = false;
    void pending.then(() => {
      settled = true;
    });

    worker.emit({ type: "faces", id: "stray", faces: [FACE] });
    await Bun.sleep(0);
    expect(settled).toBe(false);

    worker.emit({ type: "faces", id: request.id, faces: [FACE] });
    expect(await pending).toEqual([FACE]);
  });

  test("rejects only the request whose error response arrives", async () => {
    const faces = createFaceWorker(createWorker);
    const failing = rejectionMessage(faces.detect(IMAGE));
    const succeeding = faces.detect(IMAGE);
    const worker = latestWorker();
    const [failingId, succeedingId] = worker.posted.map((request) => request.id);

    worker.emit({ type: "error", id: "stray", message: "other failure" });
    worker.emit({ type: "error", id: failingId, message: "model failed" });
    worker.emit({ type: "faces", id: succeedingId, faces: [FACE] });

    expect(await failing).toBe("model failed");
    expect(await succeeding).toEqual([FACE]);
  });

  test("dispose terminates the worker, rejects pending work and blocks new work", async () => {
    const faces = createFaceWorker(createWorker);
    const pending = rejectionMessage(faces.detect(IMAGE));
    const worker = latestWorker();

    faces.dispose();

    expect(worker.terminated).toBe(true);
    expect(await pending).toBe("Face worker disposed");
    expect(await rejectionMessage(faces.detect(IMAGE))).toBe("Face worker is disposed");
    expect(worker.posted).toHaveLength(1);
  });

  test("dispose is idempotent and safe before the worker exists", () => {
    const faces = createFaceWorker(createWorker);

    faces.dispose();
    faces.dispose();

    expect(FakeWorker.instances).toHaveLength(0);
  });

  test("a worker crash rejects pending work and prevents further use", async () => {
    const faces = createFaceWorker(createWorker);
    const pending = rejectionMessage(faces.detect(IMAGE));
    const worker = latestWorker();

    worker.fail("worker crashed");

    expect(await pending).toBe("worker crashed");
    expect(worker.terminated).toBe(true);
    expect(await rejectionMessage(faces.detect(IMAGE))).toBe("Face worker is disposed");
  });

  test("a factory that throws rejects the detection", async () => {
    const faces = createFaceWorker(() => {
      throw new Error("no worker support");
    });

    expect(await rejectionMessage(faces.detect(IMAGE))).toBe("no worker support");
  });

  test("the default factory uses the global Worker constructor", async () => {
    const NativeWorker = globalThis.Worker;
    globalThis.Worker = FakeWorker as unknown as typeof Worker;

    try {
      const faces = createFaceWorker();
      const pending = faces.detect(IMAGE);
      const worker = latestWorker();

      worker.emit({ type: "faces", id: worker.posted[0].id, faces: [FACE] });

      expect(await pending).toEqual([FACE]);
      faces.dispose();
      expect(worker.terminateCalls).toBe(1);
    } finally {
      globalThis.Worker = NativeWorker;
    }
  });
});
