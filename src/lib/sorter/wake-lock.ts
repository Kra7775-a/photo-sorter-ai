const VISIBILITY_CHANGE = "visibilitychange";

/** A screen wake lock sentinel, as returned by the Wake Lock API. */
export type WakeSentinel = { release(): Promise<void> };

/** The part of `navigator`/`document` the wake lock needs; tests pass a fake. */
export type WakeTarget = {
  wakeLock?: { request(type: "screen"): Promise<WakeSentinel> };
  addEventListener?: (type: "visibilitychange", listener: () => void) => void;
  removeEventListener?: (type: "visibilitychange", listener: () => void) => void;
  visibilityState?: string;
};

export type WakeHandle = { release(): Promise<void> };

type VisibilitySource = Pick<WakeTarget, "addEventListener" | "removeEventListener">;

function visibilitySource(target: WakeTarget): VisibilitySource | undefined {
  if (target.addEventListener !== undefined) {
    return target;
  }

  return typeof document === "undefined" ? undefined : document;
}

function visibilityState(target: WakeTarget): string | undefined {
  if (target.visibilityState !== undefined) {
    return target.visibilityState;
  }

  return typeof document === "undefined" ? undefined : document.visibilityState;
}

/**
 * Best-effort screen wake lock: request once, drop it when the page is hidden,
 * re-request when it becomes visible again. Never rejects and never leaks the listener.
 */
export function keepAwake(target: WakeTarget = navigator): WakeHandle {
  let sentinel: WakeSentinel | null = null;
  let active = true;
  let requesting = false;
  const source = visibilitySource(target);
  const isActive = (): boolean => active;

  async function acquire(): Promise<void> {
    if (!active || sentinel !== null || requesting) {
      return;
    }

    requesting = true;

    try {
      const lock = await target.wakeLock?.request("screen");

      if (lock === undefined) {
        return;
      }

      if (isActive() && visibilityState(target) !== "hidden") {
        sentinel = lock;
      } else {
        await lock.release();
      }
    } catch {
      // Unsupported or denied: the wake lock is best effort.
    } finally {
      requesting = false;
    }
  }

  async function drop(): Promise<void> {
    const lock = sentinel;
    sentinel = null;

    if (lock !== null) {
      try {
        await lock.release();
      } catch {
        // A failed release must not escape.
      }
    }
  }

  function onVisibilityChange(): void {
    if (!active) {
      return;
    }

    if (visibilityState(target) === "visible") {
      void acquire();
    } else {
      void drop();
    }
  }

  source?.addEventListener?.(VISIBILITY_CHANGE, onVisibilityChange);
  void acquire();

  return {
    async release(): Promise<void> {
      if (!active) {
        return;
      }

      active = false;
      source?.removeEventListener?.(VISIBILITY_CHANGE, onVisibilityChange);
      await drop();
    },
  };
}

export type WakeKeeper = {
  start(): void;
  release(): Promise<void>;
};

/** Holds at most one wake lock; release is idempotent and never rejects. */
export function createWakeKeeper(acquire: () => WakeHandle = keepAwake): WakeKeeper {
  let handle: WakeHandle | null = null;

  return {
    start(): void {
      handle ??= acquire();
    },
    async release(): Promise<void> {
      const current = handle;
      handle = null;

      try {
        await current?.release();
      } catch {
        // Best effort: a wake lock must never fail a sort.
      }
    },
  };
}
