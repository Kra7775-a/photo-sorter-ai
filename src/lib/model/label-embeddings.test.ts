import { describe, expect, mock, test } from "bun:test";

import { blendLabelEmbedding, createLabelEmbedder } from "./label-embeddings";

describe("blendLabelEmbedding", () => {
  test("blends 0.7 text with 0.3 prototype and normalizes", () => {
    const result = blendLabelEmbedding([1, 0], [0, 1]);
    const norm = Math.hypot(0.7, 0.3);

    expect(result[0]).toBeCloseTo(0.7 / norm, 10);
    expect(result[1]).toBeCloseTo(0.3 / norm, 10);
    expect(Math.hypot(...result)).toBeCloseTo(1, 10);
  });

  test("leaves text unchanged when there is no usable prototype", () => {
    expect(blendLabelEmbedding([1, 2, 3], undefined)).toEqual([1, 2, 3]);
    expect(blendLabelEmbedding([1, 2, 3], [1, 2])).toEqual([1, 2, 3]);
  });

  test("does not mutate its inputs", () => {
    const text = [3, 4];
    const prototype = [0, 5];

    blendLabelEmbedding(text, prototype);

    expect(text).toEqual([3, 4]);
    expect(prototype).toEqual([0, 5]);
  });
});

describe("createLabelEmbedder", () => {
  test("blends each label with its prototype and caches the result", async () => {
    const compute = mock(async () => [
      [1, 0],
      [0, 1],
    ]);
    const embed = createLabelEmbedder(compute);

    const first = await embed(["cat", "dog"], [], { cat: [0, 1] });
    const norm = Math.hypot(0.7, 0.3);

    expect(compute).toHaveBeenCalledTimes(1);
    expect(first[0][0]).toBeCloseTo(0.7 / norm, 10);
    expect(first[0][1]).toBeCloseTo(0.3 / norm, 10);
    // The dog has no prototype, so its text embedding is kept as-is.
    expect(first[1]).toEqual([0, 1]);

    expect(await embed(["cat", "dog"], [], { cat: [0, 1] })).toBe(first);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  test("changing a prototype vector invalidates the cache", async () => {
    let call = 0;
    const compute = mock(async () => {
      call += 1;
      return [[1, 0]];
    });
    const embed = createLabelEmbedder(compute);

    await embed(["cat"], [], { cat: [0, 1] });
    const changed = await embed(["cat"], [], { cat: [1, 0] });

    expect(compute).toHaveBeenCalledTimes(2);
    expect(changed[0][0]).toBeCloseTo(1, 10);
    expect(changed[0][1]).toBeCloseTo(0, 10);
  });

  test("adding or changing a prototype label invalidates the cache", async () => {
    const compute = mock(async () => [[1, 0]]);
    const embed = createLabelEmbedder(compute);

    await embed(["cat", "dog"], [], {});
    await embed(["cat", "dog"], [], { cat: [0, 1] });
    await embed(["cat", "dog"], [], { dog: [1, 0] });
    await embed(["cat", "dog"], [], {});

    expect(compute).toHaveBeenCalledTimes(3);
  });

  test("hints are part of the cache key", async () => {
    const compute = mock(async () => [[1, 0]]);
    const embed = createLabelEmbedder(compute);

    await embed(["cat"], ["a furry pet"], {});
    await embed(["cat"], ["a furry pet"], {});
    await embed(["cat"], [undefined], {});

    expect(compute).toHaveBeenCalledTimes(2);
  });

  test("does not mutate the text embeddings returned by the model", async () => {
    const text = [
      [1, 0],
      [0, 1],
    ];
    const embed = createLabelEmbedder(async () => text);

    await embed(["cat", "dog"], [], { cat: [0, 1], dog: [1, 0] });

    expect(text).toEqual([
      [1, 0],
      [0, 1],
    ]);
  });

  test("evicts the oldest entry when the cache is full", async () => {
    const compute = mock(async (labels: readonly string[]) => [[labels[0] === "cat" ? 1 : 0, 1]]);
    const embed = createLabelEmbedder(compute, 1);

    await embed(["cat"], [], {});
    await embed(["dog"], [], {});
    await embed(["cat"], [], {});

    expect(compute).toHaveBeenCalledTimes(3);
  });
});
