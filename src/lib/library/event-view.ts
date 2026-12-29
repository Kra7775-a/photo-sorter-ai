import { photoIdOf } from "../faces/filter";
import { hasEventDate, type LibraryEvent } from "./events";
import type { IndexedPhoto } from "./types";

export type NamedPerson = { name: string; members?: string[] };

/**
 * Indexes named people by the photo ids appearing in their member face keys,
 * so an event's cards can look up names in one pass instead of scanning every
 * person for every event.
 */
export function peopleByPhoto(people: readonly NamedPerson[]): Map<string, string[]> {
  const byPhoto = new Map<string, Set<string>>();

  for (const person of people) {
    const name = person.name.trim();

    if (name === "") {
      continue;
    }

    for (const member of person.members ?? []) {
      const photoId = photoIdOf(member);
      const names = byPhoto.get(photoId) ?? new Set<string>();
      names.add(name);
      byPhoto.set(photoId, names);
    }
  }

  return new Map([...byPhoto].map(([photoId, names]) => [photoId, [...names]]));
}

/** Unique names of people present in an event's photos, in event order. */
export function eventNames(event: LibraryEvent, byPhoto: ReadonlyMap<string, string[]>): string[] {
  return [...new Set(event.photos.flatMap((photo) => byPhoto.get(photo.id) ?? []))];
}

/** Records that have no usable capture date for event grouping. */
export function undatedPhotos(records: readonly IndexedPhoto[]): IndexedPhoto[] {
  return records.filter((photo) => !hasEventDate(photo));
}

/** First cached thumbnail URL among an event's photos. */
export function eventPreviewUrl(
  event: LibraryEvent,
  previews: Readonly<Record<string, string | undefined>>,
): string | undefined {
  return event.photos.map((photo) => previews[photo.id]).find((url) => url !== undefined);
}
