import type { IndexedPhoto } from "./types";

/** A gap of at least six hours starts a new event, even across midnight. */
export const EVENT_GAP_MS = 6 * 60 * 60 * 1000;
/** A jump of more than five kilometers from the last GPS photo starts a new event. */
export const EVENT_DISTANCE_KM = 5;

export type LibraryEvent = {
  key: string;
  label: string;
  start: number;
  end: number;
  photos: IndexedPhoto[];
};

type Gps = NonNullable<IndexedPhoto["gps"]>;
type DatedPhoto = IndexedPhoto & { takenAt: number };

const EARTH_RADIUS_KM = 6371;
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;
const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const compareIds = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Whether a photo carries a usable EXIF capture timestamp for event grouping. */
export const hasEventDate = (photo: IndexedPhoto): photo is DatedPhoto =>
  photo.takenAt !== undefined &&
  Number.isFinite(photo.takenAt) &&
  Number.isFinite(new Date(photo.takenAt).getTime());

/** Great-circle distance in kilometers between two coordinates. */
function distanceKm(a: Gps, b: Gps): number {
  const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;
  const deltaLat = toRadians(b.latitude - a.latitude);
  // Take the shorter way around the globe so 179°E to 179°W is ~2°, not ~358°.
  const lonSpan = Math.abs(b.longitude - a.longitude) % 360;
  const deltaLon = toRadians(Math.min(lonSpan, 360 - lonSpan));
  const sinLat = Math.sin(deltaLat / 2);
  const sinLon = Math.sin(deltaLon / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRadians(a.latitude)) * Math.cos(toRadians(b.latitude)) * sinLon * sinLon;

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.max(0, Math.min(1, Math.sqrt(h))));
}

function dayParts(timestamp: number): { year: number; month: number; day: number } {
  const date = new Date(timestamp);
  return { year: date.getFullYear(), month: date.getMonth(), day: date.getDate() };
}

/** Local-time English label for one day, a same-year day range, or a cross-year range. */
export function eventLabel(start: number, end: number): string {
  const from = dayParts(start);
  const to = dayParts(end);

  if (from.year === to.year && from.month === to.month && from.day === to.day) {
    return `${MONTHS[from.month]} ${from.day}, ${from.year}`;
  }
  if (from.year === to.year) {
    return `${SHORT_MONTHS[from.month]} ${from.day} – ${SHORT_MONTHS[to.month]} ${to.day}, ${to.year}`;
  }
  return `${SHORT_MONTHS[from.month]} ${from.day}, ${from.year} – ${SHORT_MONTHS[to.month]} ${to.day}, ${to.year}`;
}

function toEvent(photos: DatedPhoto[]): LibraryEvent {
  const first = photos.at(0);
  const last = photos.at(-1);
  const start = first?.takenAt ?? 0;
  const end = last?.takenAt ?? start;

  return {
    key: `event-${first?.id ?? ""}`,
    label: eventLabel(start, end),
    start,
    end,
    photos,
  };
}

/**
 * Groups dated photos into events by a six-hour time gap or a jump of more than
 * five kilometers from the most recent GPS-bearing photo in the event. Events
 * come newest first; photos inside each event stay chronological, with ties
 * broken by id. Undated records are excluded and the input is never mutated.
 */
export function groupByEvent(records: readonly IndexedPhoto[]): LibraryEvent[] {
  const dated = records
    .filter(hasEventDate)
    .sort((a, b) => a.takenAt - b.takenAt || compareIds(a.id, b.id));
  const events: LibraryEvent[] = [];
  let current: DatedPhoto[] = [];
  let lastGps: Gps | undefined;

  for (const photo of dated) {
    const previous = current.at(-1);
    const tooFar =
      lastGps !== undefined &&
      photo.gps !== undefined &&
      distanceKm(lastGps, photo.gps) > EVENT_DISTANCE_KM;

    if (previous !== undefined && (photo.takenAt - previous.takenAt >= EVENT_GAP_MS || tooFar)) {
      events.push(toEvent(current));
      current = [];
      lastGps = undefined;
    }

    current.push(photo);
    if (photo.gps !== undefined) {
      lastGps = photo.gps;
    }
  }

  if (current.length > 0) {
    events.push(toEvent(current));
  }

  return events.reverse();
}
