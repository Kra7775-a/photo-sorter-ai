import { expect, mock, test } from "bun:test";

import { keepAwake, type WakeTarget } from "./wake-lock";

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function fakeTarget() {
  const listeners = new Set<() => void>();
  const release = mock(async () => undefined);
  const request = mock(async (_type: "screen") => ({ release }));
  let visibilityState = "visible";
  const target: WakeTarget = {
    wakeLock: { request },
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
    get visibilityState() {
      return visibilityState;
    },
  };

  return {
    target,
    request,
    release,
    listeners,
    setVisibility(next: string): void {
      visibilityState = next;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

test("requests a screen lock once and releases it idempotently", async () => {
  const fake = fakeTarget();
  const lock = keepAwake(fake.target);
  await tick();

  expect(fake.request).toHaveBeenCalledTimes(1);
  expect(fake.request).toHaveBeenCalledWith("screen");

  await lock.release();
  expect(fake.release).toHaveBeenCalledTimes(1);
  expect(fake.listeners.size).toBe(0);

  await lock.release();
  expect(fake.release).toHaveBeenCalledTimes(1);
});

test("re-requests after the page becomes visible again while active", async () => {
  const fake = fakeTarget();
  const lock = keepAwake(fake.target);
  await tick();

  fake.setVisibility("hidden");
  await tick();
  expect(fake.release).toHaveBeenCalledTimes(1);

  fake.setVisibility("visible");
  await tick();
  expect(fake.request).toHaveBeenCalledTimes(2);

  await lock.release();
  fake.setVisibility("visible");
  await tick();
  expect(fake.request).toHaveBeenCalledTimes(2);
});

test("swallows a rejected request and releases as a no-op", async () => {
  const fake = fakeTarget();
  fake.request.mockImplementation(async () => {
    throw new Error("denied");
  });
  const lock = keepAwake(fake.target);
  await tick();

  expect(fake.request).toHaveBeenCalledTimes(1);
  await lock.release();
  expect(fake.release).not.toHaveBeenCalled();
});

test("does nothing when the wake lock API is missing", async () => {
  const lock = keepAwake({});
  await tick();

  await lock.release();
});
