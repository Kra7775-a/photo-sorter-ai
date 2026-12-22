import type { ReportRow } from "../archive/naming";
import type { FaceRecord } from "./store";
import type { FaceBox } from "./worker";

/** Progress of the opt-in face pass shown beside the archive progress. */
export type FaceProgress = {
  done: number;
  total: number;
  /** Photos dropped because detection fell behind, so originals are not held forever. */
  skipped: number;
  error: string | null;
};

/** Injected hooks: the worker detector, the faces store and the run identity. */
export type FaceQueueDeps = {
  detect(image: Blob): Promise<FaceBox[]>;
  put(records: readonly FaceRecord[]): Promise<void>;
  now(): number;
  runId(): string;
  onChange?(): void;
};

export type FaceQueue = {
  setEnabled(enabled: boolean): void;
  enqueue(row: ReportRow, image?: Blob): void;
  reset(): void;
  drain(): Promise<void>;
  snapshot(): FaceProgress;
};

/** Two detections at a time keep the archive stream and the UI responsive. */
export const MAX_FACE_DETECTIONS = 2;
/** Bound on waiting images: each holds an original Blob, so the queue must not grow forever. */
export const MAX_WAITING_FACES = 16;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Bounded face-detection queue for one archive sort. Detections never reject:
 * the first failure is recorded once and every queued image still completes.
 */
export function createFaceQueue(deps: FaceQueueDeps): FaceQueue {
  const waiting: { photoId: string; runId: string; image: Blob }[] = [];
  const active = new Set<Promise<void>>();
  let enabled = false;
  let done = 0;
  let total = 0;
  let skipped = 0;
  let error: string | null = null;

  function changed(): void {
    deps.onChange?.();
  }

  async function detect(item: { photoId: string; runId: string; image: Blob }): Promise<void> {
    try {
      const faces = await deps.detect(item.image);

      await deps.put([
        {
          photoId: item.photoId,
          runId: item.runId,
          faces,
          createdAt: deps.now(),
        },
      ]);
    } catch (error_) {
      // Keep the first failure: later rejections are the same broken worker.
      error ??= `Face detection failed: ${messageOf(error_)}`;
    } finally {
      done += 1;
    }
  }

  function startNext(): void {
    while (active.size < MAX_FACE_DETECTIONS && waiting.length > 0) {
      const item = waiting.shift();

      if (item === undefined) {
        return;
      }

      const task = detect(item);
      active.add(task);
      void task.finally(() => {
        active.delete(task);
        startNext();
        changed();
      });
    }
  }

  return {
    setEnabled(next) {
      enabled = next;

      if (!enabled) {
        waiting.length = 0;
      }
    },
    enqueue(row, image) {
      if (!enabled || image === undefined || row.archivedName === undefined) {
        return;
      }
      if (row.archivedName === "") {
        return;
      }

      const runId = deps.runId();

      total += 1;
      if (waiting.length >= MAX_WAITING_FACES) {
        // Detection fell behind: drop this photo instead of holding every original.
        skipped += 1;
        done += 1;
        changed();
        return;
      }
      waiting.push({ photoId: `${runId}:${row.archivedName}`, runId, image });
      startNext();
      changed();
    },
    reset() {
      waiting.length = 0;
      done = 0;
      total = 0;
      skipped = 0;
      error = null;
      changed();
    },
    async drain() {
      while (active.size > 0 || waiting.length > 0) {
        startNext();
        await Promise.all(active);
      }
    },
    snapshot() {
      return { done, total, skipped, error };
    },
  };
}
