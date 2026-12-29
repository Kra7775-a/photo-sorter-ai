import { describe, expect, test } from "bun:test";

import { eventNames, eventPreviewUrl, peopleByPhoto, undatedPhotos } from "./event-view";
import type { LibraryEvent } from "./events";
import type { IndexedPhoto } from "./types";

const photo = (id: string): IndexedPhoto => ({
  id,
  runId: "run-1",
  source: `${id}.jpg`,
  archivedName: `photos/${id}.jpg`,
  category: "nature",
  status: "sorted",
  score: 0.5,
  embedding: Int8Array.from([127, 0]),
  createdAt: 0,
});

const event: LibraryEvent = {
  key: "event-a",
  label: "December 31, 2023",
  start: 0,
  end: 0,
  photos: [photo("a"), photo("b")],
};

describe("peopleByPhoto", () => {
  test("indexes trimmed non-empty names by photo id, deduplicating repeated members", () => {
    const result = peopleByPhoto([
      { name: " Son ", members: ["a#0", "a#1", "hash#with#2"] },
      { name: "Dad", members: ["a#0", "b#0"] },
      { name: "   ", members: ["b#1"] },
      { name: "Unassigned" },
    ]);

    expect(result.get("a")).toEqual(["Son", "Dad"]);
    expect(result.get("b")).toEqual(["Dad"]);
    expect(result.get("hash#with")).toEqual(["Son"]);
    expect(result.has("Unassigned")).toBe(false);
    expect(result.size).toBe(3);
  });

  test("returns an empty map without people", () => {
    expect(peopleByPhoto([]).size).toBe(0);
  });
});

describe("eventNames", () => {
  test("collects unique names of people across an event's photos", () => {
    const names = peopleByPhoto([
      { name: "Son", members: ["a#0"] },
      { name: "Dad", members: ["b#0"] },
    ]);

    expect(eventNames(event, names)).toEqual(["Son", "Dad"]);
    expect(eventNames(event, new Map())).toEqual([]);
  });
});

describe("undatedPhotos", () => {
  test("keeps records without a finite EXIF timestamp", () => {
    expect(undatedPhotos([photo("a"), { ...photo("b"), takenAt: Number.NaN }])).toHaveLength(2);
    expect(undatedPhotos([{ ...photo("a"), takenAt: 1000 }, photo("b")]).map((p) => p.id)).toEqual([
      "b",
    ]);
  });
});

describe("eventPreviewUrl", () => {
  test("returns the first cached preview in event order", () => {
    expect(eventPreviewUrl(event, { b: "url-b", a: "url-a" })).toBe("url-a");
    expect(eventPreviewUrl(event, { b: "url-b" })).toBe("url-b");
    expect(eventPreviewUrl(event, {})).toBeUndefined();
  });
});
