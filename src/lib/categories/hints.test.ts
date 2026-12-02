import { describe, expect, mock, test } from "bun:test";

import { hintsForLabels, loadHints } from "./hints";
import type { CategoryStore } from "./types";

const PROFILES = [
  { label: "people", hint: "street portraits", exampleIds: [], updatedAt: 1 },
  { label: "food", hint: "plated meals", exampleIds: [], updatedAt: 2 },
];

function store(overrides: Partial<CategoryStore> = {}): CategoryStore {
  return {
    all: async () => PROFILES,
    put: async () => undefined,
    rename: async () => undefined,
    remove: async () => undefined,
    record: async () => undefined,
    addExample: async () => undefined,
    corrections: async () => [],
    deleteCorrections: async () => undefined,
    close: () => undefined,
    ...overrides,
  };
}

describe("hintsForLabels", () => {
  test("aligns hints with labels and uses an empty string for unknown labels", () => {
    expect(hintsForLabels(PROFILES, ["food", "people", "nature"])).toEqual([
      "plated meals",
      "street portraits",
      "",
    ]);
  });
});

describe("loadHints", () => {
  test("reads profiles and closes the short-lived store", async () => {
    const close = mock(() => undefined);

    const result = await loadHints(async () => store({ close }), ["people"]);

    expect(result).toEqual(["street portraits"]);
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("closes the store even when reading fails", async () => {
    const close = mock(() => undefined);
    const failing = store({
      all: async () => {
        throw new Error("read failed");
      },
      close,
    });

    let message = "";

    try {
      await loadHints(async () => failing, ["people"]);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toBe("read failed");
    expect(close).toHaveBeenCalledTimes(1);
  });
});
