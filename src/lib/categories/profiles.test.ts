import { describe, expect, test } from "bun:test";

import { PHOTO_ARCHIVE_PROFILE, profilesForPreset } from "./profiles";
import type { CategoryProfile } from "./types";

const LABELS = ["people", "food", "animals", "nature", "architecture", "art", "transport"];

const HINTS = [
  "portraits of people, faces",
  "plated meals and dishes",
  "pets and wildlife, birds, insects",
  "landscapes, mountains, forests, water, flowers",
  "buildings, city streets, bridges, landmarks",
  "sculptures, paintings, drawings, handmade objects",
  "cars, trains, boats, bicycles",
];

describe("PHOTO_ARCHIVE_PROFILE", () => {
  test("has seven exact labels and one aligned non-empty English hint per label", () => {
    expect(PHOTO_ARCHIVE_PROFILE.labels).toEqual(LABELS);
    expect(PHOTO_ARCHIVE_PROFILE.hints).toHaveLength(PHOTO_ARCHIVE_PROFILE.labels.length);

    for (const hint of PHOTO_ARCHIVE_PROFILE.hints) {
      expect(hint.length).toBeGreaterThan(0);
      expect(hint).toMatch(/^[a-z ,]+$/);
    }
  });
});

describe("profilesForPreset", () => {
  test("returns one profile per label with preset hints and keeps learned data for a kept label", () => {
    const existing: CategoryProfile[] = [
      { label: "nature", hint: "stale hint", exampleIds: ["i1"], updatedAt: 7 },
    ];

    const result = profilesForPreset(PHOTO_ARCHIVE_PROFILE, existing, 99);

    expect(result).toHaveLength(PHOTO_ARCHIVE_PROFILE.labels.length);
    expect(result.map((profile) => profile.label)).toEqual([...LABELS]);
    expect(result.map((profile) => profile.hint)).toEqual(HINTS);

    const nature = result.find((profile) => profile.label === "nature");
    expect(nature?.exampleIds).toEqual(["i1"]);
    expect(nature?.updatedAt).toBe(7);
  });

  test("drops labels outside the preset and uses fallback values for unknown labels", () => {
    const existing: CategoryProfile[] = [
      { label: "documents", hint: "scanned pages", exampleIds: ["d1"], updatedAt: 5 },
    ];

    const result = profilesForPreset(PHOTO_ARCHIVE_PROFILE, existing, 99);

    expect(result.some((profile) => profile.label === "documents")).toBe(false);

    const food = result.find((profile) => profile.label === "food");
    expect(food?.exampleIds).toEqual([]);
    expect(food?.updatedAt).toBe(99);
  });
});
