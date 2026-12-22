import type { sortArchive } from "../archive/sort";
import { createFaceWorker } from "../faces/client";
import { createFaceQueue, type FaceQueueDeps, type FaceProgress } from "../faces/queue";
import { putFaces } from "../faces/store";

export const DETECT_FACES_KEY = "photo-sorter-detect-faces";

/** Storage, clock and injectable face hooks for the opt-in sorting pass. */
export type FaceIntegrationDeps = {
  storage: Pick<Storage, "getItem" | "setItem">;
  now(): number;
  detectFaces?: FaceQueueDeps["detect"];
  putFaces?: FaceQueueDeps["put"];
};

export type FacesSnapshot = {
  detectFaces: boolean;
  faces: FaceProgress;
};

export type FaceIntegration = {
  /** Wraps the archive sort: resets progress, queues results and drains at the end. */
  sort: typeof sortArchive;
  snapshot(): FacesSnapshot;
  actions: { setDetectFaces(next: boolean): void };
  dispose(): void;
};

/**
 * Opt-in face detection around one archive sort. The switch lives in local
 * storage, and the face worker is only created on the first detection.
 */
export function createFaces(
  deps: FaceIntegrationDeps,
  sort: typeof sortArchive,
  runId: () => string,
  onChange: () => void,
): FaceIntegration {
  const worker = createFaceWorker();
  const queue = createFaceQueue({
    detect: deps.detectFaces ?? worker.detect.bind(worker),
    put: deps.putFaces ?? putFaces,
    now: () => deps.now(),
    runId,
    onChange,
  });
  let enabled = deps.storage.getItem(DETECT_FACES_KEY) === "true";

  queue.setEnabled(enabled);

  const sorted: typeof sortArchive = async (file, labels, classify, options, classifyBatch) => {
    queue.reset();

    try {
      return await sort(
        file,
        labels,
        classify,
        {
          ...options,
          onResult: (row, image, embedding) => {
            options?.onResult?.(row, image, embedding);
            queue.enqueue(row, image);
          },
        },
        classifyBatch,
      );
    } finally {
      // Face work is best effort, but it must finish before the run is reported.
      await queue.drain();
    }
  };

  return {
    sort: sorted,
    snapshot: () => ({ detectFaces: enabled, faces: queue.snapshot() }),
    actions: {
      setDetectFaces(next) {
        enabled = next;
        deps.storage.setItem(DETECT_FACES_KEY, String(next));
        queue.setEnabled(next);
        onChange();
      },
    },
    dispose() {
      worker.dispose();
    },
  };
}
