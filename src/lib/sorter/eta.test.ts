import { describe, expect, test } from "bun:test";

import { createArchiveEta, estimateEtaSeconds, formatEta } from "./eta";

function tracker() {
  let now = 1000;
  const eta = createArchiveEta(() => now);

  return {
    eta,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe("estimateEtaSeconds", () => {
  test("is null before any item is done or when the total is unknown", () => {
    expect(estimateEtaSeconds(2000, 0, 10)).toBeNull();
    expect(estimateEtaSeconds(2000, 2, 0)).toBeNull();
  });

  test("is null once the archive is finished", () => {
    expect(estimateEtaSeconds(2000, 10, 10)).toBeNull();
    expect(estimateEtaSeconds(2000, 12, 10)).toBeNull();
  });

  test("rounds the running average to seconds", () => {
    expect(estimateEtaSeconds(2000, 2, 10)).toBe(8);
    expect(estimateEtaSeconds(3000, 4, 10)).toBe(5);
    expect(estimateEtaSeconds(1000, 1, 4)).toBe(3);
  });

  test("never returns a negative or NaN value", () => {
    expect(estimateEtaSeconds(-1000, 1, 4)).toBe(0);
    expect(estimateEtaSeconds(Number.NaN, 1, 4)).toBeNull();
    expect(estimateEtaSeconds(Number.POSITIVE_INFINITY, 1, 4)).toBeNull();
  });

  test("is null for negative done, zero or negative total, and overshoot", () => {
    expect(estimateEtaSeconds(1000, -1, 4)).toBeNull();
    expect(estimateEtaSeconds(1000, 1, 0)).toBeNull();
    expect(estimateEtaSeconds(1000, 1, -4)).toBeNull();
    expect(estimateEtaSeconds(1000, 5, 4)).toBeNull();
  });
});

describe("formatEta", () => {
  test("is empty without an estimate", () => {
    expect(formatEta(null)).toBe("");
  });

  test("uses seconds under a minute and minutes above", () => {
    expect(formatEta(30)).toBe("about 30 s left");
    expect(formatEta(59)).toBe("about 59 s left");
    expect(formatEta(60)).toBe("about 1 min left");
    expect(formatEta(90)).toBe("about 2 min left");
  });
});

describe("createArchiveEta", () => {
  test("has no estimate when update arrives before start", () => {
    const { eta } = tracker();

    eta.update({ done: 2, total: 10, current: "a.jpg" });
    expect(eta.etaSeconds).toBeNull();
  });

  test("has no estimate before progress carries a total", () => {
    const { eta } = tracker();

    expect(eta.etaSeconds).toBeNull();

    eta.start("holiday.zip");

    expect(eta.progress).toEqual({ done: 0, total: 0, current: "holiday.zip" });
    expect(eta.etaSeconds).toBeNull();

    eta.update({ done: 0, total: 5, current: "" });

    expect(eta.etaSeconds).toBeNull();
  });

  test("estimates the remaining time after a batch", () => {
    const { eta, advance } = tracker();

    eta.start("holiday.zip");
    advance(2000);
    eta.update({ done: 2, total: 10, current: "a.jpg" });

    expect(eta.percent).toBe(20);
    expect(eta.etaSeconds).toBe(8);
  });

  test("drops the estimate once progress reaches the total", () => {
    const { eta, advance } = tracker();

    eta.start("holiday.zip");
    advance(2000);
    eta.update({ done: 2, total: 10, current: "a.jpg" });
    eta.update({ done: 10, total: 10, current: "z.jpg" });

    expect(eta.etaSeconds).toBeNull();
  });

  test("finish clears progress, percent and the estimate", () => {
    const { eta, advance } = tracker();

    eta.start("holiday.zip");
    advance(2000);
    eta.update({ done: 2, total: 10, current: "a.jpg" });
    eta.finish();

    expect(eta.progress).toBeNull();
    expect(eta.percent).toBe(0);
    expect(eta.etaSeconds).toBeNull();
  });
});
