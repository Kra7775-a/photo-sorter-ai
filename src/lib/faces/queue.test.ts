import { describe, expect, mock, test } from "bun:test";

import type { ReportRow } from "../archive/naming";
import {
  createFaceQueue,
  MAX_FACE_DETECTIONS,
  MAX_WAITING_FACES,
  type FaceQueueDeps,
} from "./queue";

function row(archivedName?: string): ReportRow {
  return {
    source: "album/a.jpg",
    archivedName,
    category: "people",
    score: 0.9,
    margin: null,
    candidate: "people",
    runnerUp: null,
    status: "sorted",
    error: "",
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

function harness(overrides: Partial<FaceQueueDeps> = {}) {
  const detect = mock<FaceQueueDeps["detect"]>(overrides.detect ?? (async () => []));
  const put = mock<FaceQueueDeps["put"]>(overrides.put ?? (async () => undefined));
  const onChange = mock(() => undefined);
  const queue = createFaceQueue({
    detect,
    put,
    now: () => 123,
    runId: () => "run-1",
    onChange,
  });

  return { queue, detect, put, onChange };
}

describe("createFaceQueue", () => {
  test("does nothing while disabled", () => {
    const h = harness();

    h.queue.enqueue(row("people/a.jpg"), new Blob(["a"]));

    expect(h.detect).not.toHaveBeenCalled();
    expect(h.put).not.toHaveBeenCalled();
    expect(h.onChange).not.toHaveBeenCalled();
    expect(h.queue.snapshot()).toEqual({ done: 0, total: 0, skipped: 0, error: null });
  });

  test("writes one face record with the run photo id", async () => {
    const h = harness();
    h.queue.setEnabled(true);

    h.queue.enqueue(row("people/a.jpg"), new Blob(["a"]));
    await h.queue.drain();

    expect(h.detect).toHaveBeenCalledTimes(1);
    expect(h.put).toHaveBeenCalledWith([
      { photoId: "run-1:people/a.jpg", runId: "run-1", faces: [], createdAt: 123 },
    ]);
    expect(h.queue.snapshot()).toEqual({ done: 1, total: 1, skipped: 0, error: null });
    expect(h.onChange).toHaveBeenCalled();
  });

  test("ignores rows without an archived name or an image", () => {
    const h = harness();
    h.queue.setEnabled(true);

    h.queue.enqueue(row(), new Blob(["a"]));
    h.queue.enqueue(row(""), new Blob(["a"]));
    h.queue.enqueue(row("people/a.jpg"), undefined);

    expect(h.detect).not.toHaveBeenCalled();
    expect(h.queue.snapshot().total).toBe(0);
  });

  test("keeps at most two detections in flight", async () => {
    const gates = [deferred<void>(), deferred<void>(), deferred<void>()];
    let started = 0;
    const detect = mock<FaceQueueDeps["detect"]>(async () => {
      const gate = gates[started];
      started += 1;
      await gate.promise;
      return [];
    });
    const h = harness({ detect });
    h.queue.setEnabled(true);

    for (const name of ["a", "b", "c"]) {
      h.queue.enqueue(row(`people/${name}.jpg`), new Blob([name]));
    }

    expect(h.detect).toHaveBeenCalledTimes(MAX_FACE_DETECTIONS);

    for (const gate of gates) {
      gate.resolve();
    }
    await h.queue.drain();

    expect(h.detect).toHaveBeenCalledTimes(3);
    expect(h.queue.snapshot()).toEqual({ done: 3, total: 3, skipped: 0, error: null });
  });

  test("records the first rejection once and completes every item", async () => {
    const h = harness({
      detect: async () => {
        throw new Error("boom");
      },
    });
    h.queue.setEnabled(true);

    h.queue.enqueue(row("people/a.jpg"), new Blob(["a"]));
    h.queue.enqueue(row("people/b.jpg"), new Blob(["b"]));
    await h.queue.drain();

    expect(h.put).not.toHaveBeenCalled();
    expect(h.queue.snapshot()).toEqual({
      done: 2,
      total: 2,
      skipped: 0,
      error: "Face detection failed: boom",
    });
  });

  test("a failing faces write is recorded without rejecting", async () => {
    const h = harness({
      put: async () => {
        throw new Error("disk full");
      },
    });
    h.queue.setEnabled(true);

    h.queue.enqueue(row("people/a.jpg"), new Blob(["a"]));
    await h.queue.drain();

    expect(h.queue.snapshot()).toEqual({
      done: 1,
      total: 1,
      skipped: 0,
      error: "Face detection failed: disk full",
    });
  });

  test("disabling drops waiting items and reset clears progress", async () => {
    const gates = [deferred<void>(), deferred<void>()];
    let started = 0;
    const detect = mock<FaceQueueDeps["detect"]>(async () => {
      const gate = gates[started];
      started += 1;
      await gate.promise;
      return [];
    });
    const h = harness({ detect });
    h.queue.setEnabled(true);

    for (const name of ["a", "b", "c"]) {
      h.queue.enqueue(row(`people/${name}.jpg`), new Blob([name]));
    }

    h.queue.setEnabled(false);
    for (const gate of gates) {
      gate.resolve();
    }
    await h.queue.drain();

    expect(h.detect).toHaveBeenCalledTimes(2);

    h.queue.reset();

    expect(h.queue.snapshot()).toEqual({ done: 0, total: 0, skipped: 0, error: null });
  });

  test("caps waiting images and counts the rest as skipped", async () => {
    const excess = 6;
    const gates = Array.from({ length: MAX_WAITING_FACES + excess }, () => deferred<void>());
    let started = 0;
    const detect = mock<FaceQueueDeps["detect"]>(async () => {
      const gate = gates[started];
      started += 1;
      await gate.promise;
      return [];
    });
    const h = harness({ detect });
    h.queue.setEnabled(true);

    for (let index = 0; index < MAX_WAITING_FACES + excess; index++) {
      h.queue.enqueue(row(`people/${index}.jpg`), new Blob([String(index)]));
    }

    // Two active plus MAX_WAITING_FACES waiting; the rest are dropped, not buffered.
    const skipped = excess - MAX_FACE_DETECTIONS;
    expect(h.queue.snapshot().skipped).toBe(skipped);

    for (const gate of gates) {
      gate.resolve();
    }
    await h.queue.drain();

    expect(h.queue.snapshot()).toEqual({
      done: MAX_WAITING_FACES + excess,
      total: MAX_WAITING_FACES + excess,
      skipped,
      error: null,
    });
  });
});
