/** One in-flight model load; readiness stays true once the model has loaded. */
export type ModelPrefetch = {
  isReady(): boolean;
  markReady(): void;
  request(): Promise<void>;
};

/**
 * Keeps repeated prefetch triggers from starting parallel downloads. Callers
 * own the status display and can also mark readiness after a successful classify.
 */
export function createModelPrefetch(
  prepare: () => Promise<void>,
  onStart: () => void,
  onSettled: () => void,
): ModelPrefetch {
  let ready = false;
  let inFlight: Promise<void> | null = null;

  function markReady(): void {
    ready = true;
  }

  function request(): Promise<void> {
    if (ready) {
      return Promise.resolve();
    }

    if (inFlight !== null) {
      return inFlight;
    }

    onStart();
    inFlight = prepare().then(
      () => {
        ready = true;
        inFlight = null;
        onSettled();
      },
      (error: unknown) => {
        inFlight = null;
        onSettled();
        throw error;
      },
    );
    return inFlight;
  }

  return { isReady: () => ready, markReady, request };
}
