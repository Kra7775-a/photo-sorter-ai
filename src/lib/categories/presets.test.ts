import { describe, expect, mock, test } from "bun:test";

import {
  loadPresets,
  PRESETS_STORAGE_KEY,
  removePreset,
  saveNamedPreset,
  writePresets,
} from "./presets";
import type { SavedPreset } from "./presets";

const MAX_PRESETS = 12;

function preset(overrides: Partial<SavedPreset> = {}): SavedPreset {
  return {
    id: "p1",
    name: "Documents",
    labels: ["documents", "receipts"],
    hints: ["scanned pages", "store receipts"],
    ...overrides,
  };
}

function storageWith(value: string | null): Pick<Storage, "getItem"> {
  return {
    getItem: (key: string) => (key === PRESETS_STORAGE_KEY ? value : null),
  };
}

function manyPresets(count: number): SavedPreset[] {
  return Array.from({ length: count }, (_, index) =>
    preset({ id: `p${index}`, name: `Preset ${index}` }),
  );
}

describe("loadPresets", () => {
  test("returns an empty list when the key is missing", () => {
    expect(loadPresets(storageWith(null))).toEqual([]);
  });

  test("returns an empty list for malformed JSON", () => {
    expect(loadPresets(storageWith("{not json"))).toEqual([]);
  });

  test("returns an empty list when the stored value is not an array", () => {
    expect(loadPresets(storageWith('{"id":"p1"}'))).toEqual([]);
    expect(loadPresets(storageWith('"a string"'))).toEqual([]);
    expect(loadPresets(storageWith("null"))).toEqual([]);
  });

  test("ignores malformed entries but keeps valid ones in insertion order", () => {
    const stored = [
      null,
      42,
      [],
      { id: 42, name: "Non-string id", labels: ["a"], hints: [] },
      { id: "   ", name: "Empty id", labels: ["a"], hints: [] },
      { id: "p2", name: "", labels: ["a"], hints: [] },
      { id: "p3", name: 7, labels: ["a"], hints: [] },
      { id: "p4", name: "No labels", labels: [], hints: [] },
      { id: "p5", name: "Labels missing", hints: [] },
      { id: "p6", name: "Only empty labels", labels: ["  ", ""], hints: [] },
      preset({ id: "ok1", name: "First" }),
      preset({ id: "ok2", name: "Second" }),
    ];

    expect(loadPresets(storageWith(JSON.stringify(stored)))).toEqual([
      preset({ id: "ok1", name: "First" }),
      preset({ id: "ok2", name: "Second" }),
    ]);
  });

  test("trims names, labels and hints and pads or truncates hints to align with labels", () => {
    const stored = [
      {
        id: " p1 ",
        name: "  Documents  ",
        labels: [" documents ", " receipts ", " "],
        hints: [" scanned pages "],
      },
      {
        id: "p2",
        name: "Products",
        labels: ["products", "boxes"],
        hints: ["catalog items", "shipping boxes", "extra hint"],
      },
      { id: "p3", name: "No hints", labels: ["wildlife"] },
      { id: "p4", name: "Bad hints", labels: ["nature"], hints: "not an array" },
      { id: "p5", name: "Non-string hints", labels: ["art", "music"], hints: [3, "tunes"] },
    ];

    expect(loadPresets(storageWith(JSON.stringify(stored)))).toEqual([
      preset({
        id: "p1",
        name: "Documents",
        labels: ["documents", "receipts"],
        hints: ["scanned pages", ""],
      }),
      preset({
        id: "p2",
        name: "Products",
        labels: ["products", "boxes"],
        hints: ["catalog items", "shipping boxes"],
      }),
      preset({
        id: "p3",
        name: "No hints",
        labels: ["wildlife"],
        hints: [""],
      }),
      preset({
        id: "p4",
        name: "Bad hints",
        labels: ["nature"],
        hints: [""],
      }),
      preset({
        id: "p5",
        name: "Non-string hints",
        labels: ["art", "music"],
        hints: ["", "tunes"],
      }),
    ]);
  });

  test("caps valid presets at 12", () => {
    const stored = [...manyPresets(14), preset({ id: "last", name: "Last" })];

    expect(loadPresets(storageWith(JSON.stringify(stored)))).toEqual(manyPresets(12));
  });
});

describe("writePresets", () => {
  test("writes JSON under the storage key and caps at 12 presets", () => {
    const setItem = mock((_key: string, _value: string) => undefined);
    const presets = manyPresets(14);

    writePresets({ setItem }, presets);

    expect(setItem).toHaveBeenCalledTimes(1);
    const [key, value] = setItem.mock.calls[0] ?? [];
    expect(key).toBe(PRESETS_STORAGE_KEY);
    expect(JSON.parse(value)).toEqual(manyPresets(12));
  });
});

describe("saveNamedPreset", () => {
  test("appends a trimmed preset with aligned hints without mutating the input", () => {
    const existing = [preset({ id: "old", name: "Old" })];

    const result = saveNamedPreset(
      existing,
      "  New preset  ",
      [" documents ", " receipts ", " "],
      [" scanned pages ", "store receipts", "unused"],
      "new-id",
    );

    expect(result.error).toBeUndefined();
    expect(result.presets).toEqual([
      preset({ id: "old", name: "Old" }),
      preset({
        id: "new-id",
        name: "New preset",
        labels: ["documents", "receipts"],
        hints: ["scanned pages", "store receipts"],
      }),
    ]);
    expect(existing).toEqual([preset({ id: "old", name: "Old" })]);
    expect(result.presets).not.toBe(existing);
  });

  test("pads missing hints with empty strings", () => {
    const result = saveNamedPreset([], "Short", ["one", "two"], ["only one"], "id");

    expect(result.presets).toEqual([
      preset({ id: "id", name: "Short", labels: ["one", "two"], hints: ["only one", ""] }),
    ]);
  });

  test("rejects an empty or whitespace-only name with an unchanged list", () => {
    const existing = [preset()];

    for (const name of ["", "   "]) {
      const result = saveNamedPreset(existing, name, ["a"], [""], "id");
      expect(result.error).toBeTruthy();
      expect(result.presets).toEqual(existing);
      expect(result.presets).not.toBe(existing);
    }
  });

  test("rejects a duplicate name case-insensitively with an unchanged list", () => {
    const existing = [preset({ id: "p1", name: "Documents" }), preset({ id: "p2", name: "Other" })];

    const result = saveNamedPreset(existing, "  dOCUMENTS ", ["a"], [""], "id");

    expect(result.error).toBeTruthy();
    expect(result.error).toContain("already exists");
    expect(result.presets).toEqual(existing);
  });

  test("rejects a save when 12 presets already exist", () => {
    const existing = manyPresets(MAX_PRESETS);

    const result = saveNamedPreset(existing, "Thirteenth", ["a"], [""], "id");

    expect(result.error).toBeTruthy();
    expect(result.error).toContain("12");
    expect(result.presets).toEqual(existing);
  });

  test("rejects a save with no valid labels", () => {
    const existing = [preset()];

    const result = saveNamedPreset(existing, "Empty", [" ", ""], ["", ""], "id");

    expect(result.error).toBeTruthy();
    expect(result.presets).toEqual(existing);
  });
});

describe("removePreset", () => {
  test("removes only the matching id and preserves insertion order", () => {
    const existing = [
      preset({ id: "p1", name: "First" }),
      preset({ id: "p2", name: "Second" }),
      preset({ id: "p3", name: "Third" }),
    ];

    expect(removePreset(existing, "p2")).toEqual([
      preset({ id: "p1", name: "First" }),
      preset({ id: "p3", name: "Third" }),
    ]);
    expect(existing).toHaveLength(3);
  });

  test("returns an equal list when the id is unknown", () => {
    const existing = [preset()];

    expect(removePreset(existing, "missing")).toEqual(existing);
    expect(removePreset(existing, "missing")).not.toBe(existing);
  });
});
