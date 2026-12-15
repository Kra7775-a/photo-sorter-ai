import { describe, expect, test } from "bun:test";

import { quantizeEmbedding } from "./quantize";

function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let left = 0;
  let right = 0;
  for (let index = 0; index < a.length; index += 1) {
    dot += a[index] * b[index];
    left += a[index] ** 2;
    right += b[index] ** 2;
  }
  return dot / (Math.sqrt(left) * Math.sqrt(right));
}

describe("quantizeEmbedding", () => {
  test("scales normalized values by 127 and clamps out-of-range inputs", () => {
    expect([...quantizeEmbedding([1, -1, 0.25, -0.25, 4, -4])]).toEqual([
      127, -127, 32, -32, 127, -127,
    ]);
  });

  test("keeps cosine similarity within a small rounding error", () => {
    const left = [0.6, 0.8, 0, -0.2];
    const right = [0.8, 0.5, 0.3, -0.1];
    const quantizedLeft = [...quantizeEmbedding(left)].map((value) => value / 127);
    const quantizedRight = [...quantizeEmbedding(right)].map((value) => value / 127);

    expect(Math.abs(cosine(quantizedLeft, quantizedRight) - cosine(left, right))).toBeLessThan(
      0.01,
    );
  });

  test("returns an empty byte array for no values", () => {
    expect(quantizeEmbedding([])).toEqual(new Int8Array(0));
  });
});
