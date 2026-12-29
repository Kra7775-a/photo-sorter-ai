import { describe, expect, test } from "bun:test";

import { EVENT_DISTANCE_KM, EVENT_GAP_MS, eventLabel, groupByEvent, hasEventDate } from "./events";
import type { IndexedPhoto } from "./types";

type Gps = NonNullable<IndexedPhoto["gps"]>;

const photo = (id: string, takenAt?: number, gps?: Gps): IndexedPhoto => ({
  id,
  runId: "run-1",
  source: `${id}.jpg`,
  archivedName: `photos/${id}.jpg`,
  category: "nature",
  status: "sorted",
  score: 0.5,
  embedding: Int8Array.from([127, 0]),
  createdAt: 0,
  takenAt,
  gps,
});

/** Local noon-ish timestamps keep the calendar day stable in every time zone. */
const localTime = (year: number, month: number, day: number, hour = 12, minute = 0): number =>
  new Date(year, month - 1, day, hour, minute).getTime();

const ids = (photos: readonly IndexedPhoto[]): string[] => photos.map((entry) => entry.id);

const at = (latitude: number, longitude = 37.6173): Gps => ({ latitude, longitude });

describe("constants", () => {
  test("uses the specified gap and distance thresholds", () => {
    expect(EVENT_GAP_MS).toBe(6 * 60 * 60 * 1000);
    expect(EVENT_DISTANCE_KM).toBe(5);
  });
});

describe("eventLabel", () => {
  test("uses the full month name for a single calendar day", () => {
    expect(eventLabel(localTime(2023, 12, 31), localTime(2023, 12, 31, 23))).toBe(
      "December 31, 2023",
    );
  });

  test("uses short month names for a range across days in one year", () => {
    expect(eventLabel(localTime(2023, 12, 30, 23), localTime(2023, 12, 31, 1))).toBe(
      "Dec 30 – Dec 31, 2023",
    );
  });

  test("repeats the year on both ends of a range across years", () => {
    expect(eventLabel(localTime(2023, 12, 31, 23), localTime(2024, 1, 1, 1))).toBe(
      "Dec 31, 2023 – Jan 1, 2024",
    );
    expect(eventLabel(localTime(2023, 12, 31, 23), localTime(2024, 12, 1, 1))).toBe(
      "Dec 31, 2023 – Dec 1, 2024",
    );
  });
});

describe("groupByEvent", () => {
  test("keeps a midnight-crossing celebration in one event", () => {
    const first = localTime(2023, 12, 31, 23);
    const second = localTime(2023, 12, 31, 23, 40);
    const third = localTime(2024, 1, 1, 1, 30);
    const records = [photo("a", first), photo("b", second), photo("c", third)];

    const events = groupByEvent(records);

    expect(events).toHaveLength(1);
    expect(events[0]?.key).toBe("event-a");
    expect(events[0]?.label).toBe("Dec 31, 2023 – Jan 1, 2024");
    expect(events[0]?.start).toBe(first);
    expect(events[0]?.end).toBe(third);
    expect(ids(events[0]?.photos ?? [])).toEqual(["a", "b", "c"]);
  });

  test("splits at the 6-hour gap boundary", () => {
    const start = localTime(2024, 6, 1, 8);
    const justUnder = start + 5 * 60 * 60 * 1000 + 59 * 60 * 1000;

    const close = groupByEvent([photo("a", start), photo("b", justUnder)]);
    expect(close).toHaveLength(1);
    expect(ids(close[0]?.photos ?? [])).toEqual(["a", "b"]);

    const atBoundary = groupByEvent([photo("a", start), photo("b", start + EVENT_GAP_MS)]);
    expect(atBoundary).toHaveLength(2);
    expect(atBoundary.map((event) => event.key)).toEqual(["event-b", "event-a"]);
  });

  test("splits on GPS distance over 5 km and ignores photos without GPS", () => {
    const start = localTime(2024, 5, 10, 12);
    const hour = 60 * 60 * 1000;
    const records = [
      photo("near-1", start, at(55.7558)),
      photo("no-gps", start + hour),
      photo("near-2", start + 2 * hour, at(55.796)),
      photo("far", start + 3 * hour, at(55.85)),
    ];

    const events = groupByEvent(records);

    expect(events).toHaveLength(2);
    expect(events.map((event) => event.key)).toEqual(["event-far", "event-near-1"]);
    expect(ids(events[1]?.photos ?? [])).toEqual(["near-1", "no-gps", "near-2"]);
    expect(ids(events[0]?.photos ?? [])).toEqual(["far"]);
  });

  test("measures distance from the most recent GPS-bearing photo in the event", () => {
    const start = localTime(2024, 5, 10, 12);
    const hour = 60 * 60 * 1000;
    const records = [
      photo("p1", start, at(55.7558)),
      photo("p2", start + hour, at(55.796)),
      photo("p3", start + 2 * hour, at(55.8362)),
      photo("p4", start + 3 * hour, at(55.89)),
    ];

    const events = groupByEvent(records);

    expect(events.map((event) => ids(event.photos))).toEqual([["p4"], ["p1", "p2", "p3"]]);
  });

  test("takes the short path across the date line for GPS distance", () => {
    const start = localTime(2024, 5, 10, 12);
    const hour = 60 * 60 * 1000;
    const records = [
      photo("west", start, { latitude: 0, longitude: 179.99 }),
      photo("east", start + hour, { latitude: 0, longitude: -179.99 }),
    ];

    expect(ids(groupByEvent(records)[0]?.photos ?? [])).toEqual(["west", "east"]);
    expect(hasEventDate(records[0])).toBe(true);
    expect(hasEventDate(photo("undated"))).toBe(false);
  });

  test("ignores undated and invalid timestamps", () => {
    const records = [
      photo("missing"),
      photo("nan", Number.NaN),
      photo("infinity", Number.POSITIVE_INFINITY),
      photo("out-of-range", 1e20),
      photo("dated-1", localTime(2023, 12, 31, 22)),
      photo("dated-2", localTime(2023, 12, 31, 23)),
    ];

    const events = groupByEvent(records);

    expect(events).toHaveLength(1);
    expect(events[0]?.label).toBe("December 31, 2023");
    expect(ids(events[0]?.photos ?? [])).toEqual(["dated-1", "dated-2"]);
    expect(groupByEvent([])).toEqual([]);
  });

  test("orders events newest first with deterministic keys and stable ties", () => {
    const base = localTime(2024, 3, 1, 12);
    const day = 24 * 60 * 60 * 1000;
    const records = [
      // Deliberately unsorted input; two photos share the same timestamp.
      photo("mid-b", base),
      photo("old", base - 4 * day),
      photo("mid-a", base),
      photo("new", base + 2 * day),
    ];

    const events = groupByEvent(records);

    expect(events.map((event) => event.key)).toEqual(["event-new", "event-mid-a", "event-old"]);
    expect(events.map((event) => event.start)).toEqual([base + 2 * day, base, base - 4 * day]);
    expect(ids(events[1]?.photos ?? [])).toEqual(["mid-a", "mid-b"]);
    expect(groupByEvent(records)).toEqual(events);
    expect(ids(records)).toEqual(["mid-b", "old", "mid-a", "new"]);
  });

  test("breaks timestamp ties by id regardless of input order", () => {
    const base = localTime(2024, 3, 1, 12);
    const events = groupByEvent([photo("c", base), photo("a", base), photo("b", base)]);

    expect(events).toHaveLength(1);
    expect(ids(events[0]?.photos ?? [])).toEqual(["a", "b", "c"]);
  });

  test("splits on GPS distance at the 5 km boundary away from the equator", () => {
    const start = localTime(2024, 5, 10, 12);
    const hour = 60 * 60 * 1000;
    const base = { latitude: 55.7558, longitude: 37.6173 };

    const under = groupByEvent([
      photo("p1", start, base),
      photo("p2", start + hour, { ...base, latitude: base.latitude + 0.0449 }),
    ]);
    expect(under).toHaveLength(1);

    const over = groupByEvent([
      photo("p1", start, base),
      photo("p2", start + hour, { ...base, latitude: base.latitude + 0.0451 }),
    ]);
    expect(over).toHaveLength(2);
  });
});
