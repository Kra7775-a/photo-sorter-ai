import { describe, expect, test } from "bun:test";

import { findDuplicates } from "./duplicates";

type Entry = {
  id: string;
  archivedName: string;
  embedding: Int8Array;
  hash?: string;
};

const entry = (id: string, embedding: readonly number[], hash?: string): Entry => ({
  id,
  archivedName: `nature/${id}.jpg`,
  embedding: Int8Array.from(embedding),
  ...(hash === undefined ? {} : { hash }),
});

/** Components as sorted id lists, independent of which member is the original. */
function groups(entries: readonly Entry[], threshold?: number): string[][] {
  const duplicates = findDuplicates(entries, threshold);
  const members = new Map<string, string[]>();

  for (const { id } of entries) {
    const original = duplicates.get(id) ?? id;
    const group = members.get(original) ?? [];
    group.push(id);
    members.set(original, group);
  }

  return [...members.values()]
    .map((group) => group.sort())
    .sort((left, right) => left[0].localeCompare(right[0]));
}

describe("findDuplicates", () => {
  test("returns an empty map for no entries or a single entry", () => {
    expect(findDuplicates([])).toEqual(new Map());
    expect(findDuplicates([entry("only", [127, 0])])).toEqual(new Map());
  });

  test("groups entries that share a non-empty hash even when embeddings disagree", () => {
    const entries = [entry("first", [127, 0], "same"), entry("second", [0, 127], "same")];

    expect([...findDuplicates(entries)]).toEqual([["second", "first"]]);
  });

  test("applies the hash rule to unusable embeddings", () => {
    const entries = [entry("empty", [], "same"), entry("short", [127], "same")];

    expect([...findDuplicates(entries)]).toEqual([["short", "empty"]]);
  });

  test("does not group empty or missing hashes", () => {
    const entries = [
      entry("a", [127, 0, 0, 0], ""),
      entry("b", [0, 127, 0, 0], ""),
      entry("c", [0, 0, 127, 0]),
      entry("d", [0, 0, 0, 127]),
    ];

    expect(findDuplicates(entries).size).toBe(0);
  });

  test("groups near-duplicates at or above the threshold", () => {
    expect([...findDuplicates([entry("a", [127, 0]), entry("b", [127, 0])])]).toEqual([["b", "a"]]);
    // Orthogonal embeddings score exactly 0: the comparison is inclusive.
    expect([...findDuplicates([entry("a", [127, 0]), entry("b", [0, 127])], 0)]).toEqual([
      ["b", "a"],
    ]);
  });

  test("keeps entries below the threshold apart", () => {
    const entries = [entry("a", [127, 0]), entry("b", [90, 90])];

    // Cosine is 1/sqrt(2) ~= 0.707.
    expect(findDuplicates(entries).size).toBe(0);
    expect(findDuplicates(entries, 0.8).size).toBe(0);
    expect([...findDuplicates(entries, 0.6)]).toEqual([["b", "a"]]);
  });

  test("uses the earliest entry as the original", () => {
    const duplicates = findDuplicates([
      entry("a", [127, 0]),
      entry("b", [127, 0]),
      entry("c", [127, 0]),
    ]);

    expect(duplicates.has("a")).toBe(false);
    expect(duplicates.get("b")).toBe("a");
    expect(duplicates.get("c")).toBe("a");
  });

  test("moves the original to the earliest entry when the input order changes", () => {
    const duplicates = findDuplicates([
      entry("c", [127, 0]),
      entry("b", [127, 0]),
      entry("a", [127, 0]),
    ]);

    expect(duplicates.has("c")).toBe(false);
    expect(duplicates.get("b")).toBe("c");
    expect(duplicates.get("a")).toBe("c");
  });

  test("ignores empty and mismatched-dimension embeddings", () => {
    const entries = [
      entry("empty", []),
      entry("short", [127]),
      entry("full", [127, 0]),
      entry("twin", [127, 0]),
    ];

    expect([...findDuplicates(entries)]).toEqual([["twin", "full"]]);
  });

  test("skips zero vectors even for a permissive threshold", () => {
    const entries = [entry("zero", [0, 0]), entry("zero-twin", [0, 0]), entry("full", [127, 0])];

    expect(findDuplicates(entries, -1).size).toBe(0);
  });

  test("yields the same groups for the same set in any order", () => {
    // Chained similarities: a~b and b~c, but a is far from c.
    const a = entry("a", [127, 0]);
    const b = entry("b", [127, 127]);
    const c = entry("c", [0, 127]);

    expect(groups([a, b, c], 0.7)).toEqual([["a", "b", "c"]]);
    expect(groups([c, b, a], 0.7)).toEqual([["a", "b", "c"]]);
    expect(groups([a, c, b], 0.7)).toEqual([["a", "b", "c"]]);
    // The representative is still the earliest entry of that order.
    expect(findDuplicates([a, b, c], 0.7).get("c")).toBe("a");
    expect(findDuplicates([c, b, a], 0.7).get("a")).toBe("c");
  });

  test("does not mutate the input order", () => {
    const entries = [entry("b", [127, 0]), entry("a", [127, 0])];

    findDuplicates(entries);

    expect(entries.map(({ id }) => id)).toEqual(["b", "a"]);
  });
});
