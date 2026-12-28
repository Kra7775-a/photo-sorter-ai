import { describe, expect, test } from "bun:test";

import { chooseBatchSize } from "./batch-size";

const explicit = (value: string) => ({ VITE_BATCH_SIZE: value });

describe("chooseBatchSize", () => {
  test.each(["1", "4", "16", "64"])("keeps an explicit VITE_BATCH_SIZE=%s", (value) => {
    expect(chooseBatchSize(explicit(value), { deviceMemory: 2, hardwareConcurrency: 2 })).toBe(
      Number(value),
    );
  });

  test.each(["0", "65", "abc", "1.5", ""])(
    "falls back to device hints for invalid VITE_BATCH_SIZE=%s",
    (value) => {
      expect(chooseBatchSize(explicit(value), { deviceMemory: 4, hardwareConcurrency: 8 })).toBe(4);
    },
  );

  test("maps 4 GB and 8 cores to 4", () => {
    expect(chooseBatchSize(undefined, { deviceMemory: 4, hardwareConcurrency: 8 })).toBe(4);
  });

  test("maps 2 GB to 2", () => {
    expect(chooseBatchSize(undefined, { deviceMemory: 2 })).toBe(2);
  });

  test("caps a large device by half its cores", () => {
    expect(chooseBatchSize(undefined, { deviceMemory: 8, hardwareConcurrency: 4 })).toBe(2);
  });

  test("uses 8 when the hints are unknown", () => {
    expect(chooseBatchSize(undefined, {})).toBe(8);
    expect(
      chooseBatchSize(undefined, {
        deviceMemory: Number.NaN,
        hardwareConcurrency: Number.POSITIVE_INFINITY,
      }),
    ).toBe(8);
  });

  test("clamps device values into the 1..64 range", () => {
    expect(chooseBatchSize(undefined, { deviceMemory: 1000 })).toBe(8);
    expect(chooseBatchSize(undefined, { deviceMemory: 0.5 })).toBe(2);
  });

  test("treats zero and negative device hints as unknown", () => {
    expect(chooseBatchSize(undefined, { deviceMemory: 0 })).toBe(8);
    expect(chooseBatchSize(undefined, { deviceMemory: -4 })).toBe(8);
    expect(chooseBatchSize(undefined, { deviceMemory: 8, hardwareConcurrency: 0 })).toBe(8);
    expect(chooseBatchSize(undefined, { deviceMemory: 8, hardwareConcurrency: -2 })).toBe(8);
  });

  test("treats a missing env object like an empty one", () => {
    expect(chooseBatchSize(undefined, { deviceMemory: 4, hardwareConcurrency: 8 })).toBe(4);
    expect(chooseBatchSize({ VITE_BATCH_SIZE: undefined }, { deviceMemory: 4 })).toBe(4);
  });
});
