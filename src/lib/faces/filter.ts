import type { FaceCluster } from "./cluster";
import type { FaceRecord, PersonRecord } from "./store";
import type { FaceBox } from "./worker";

/** The member key of one face: its photo id plus the face position in that photo. */
export function faceKey(photoId: string, faceIndex: number): string {
  return `${photoId}#${faceIndex}`;
}

/** Every stored face keyed by member key, in record order. */
function facesByKey(records: readonly FaceRecord[]): Map<string, FaceBox> {
  const byKey = new Map<string, FaceBox>();

  for (const record of records) {
    for (const [index, face] of record.faces.entries()) {
      byKey.set(faceKey(record.photoId, index), face);
    }
  }

  return byKey;
}

/**
 * Turns flattened face indices (what `clusterFaces` returns) into member keys.
 * Indices count every face in record order, including faces clustering skipped.
 */
export function memberKeysFor(records: readonly FaceRecord[], faces: readonly number[]): string[] {
  const wanted = new Set(faces);
  const keys: string[] = [];
  let index = 0;

  for (const record of records) {
    for (let local = 0; local < record.faces.length; local += 1) {
      if (wanted.has(index)) {
        keys.push(faceKey(record.photoId, local));
      }
      index += 1;
    }
  }

  return keys;
}

/**
 * Mean descriptor of the member faces, quantized to signed bytes like the
 * photo embeddings. Unknown members are skipped; no usable face means an
 * empty centroid. Descriptors are compared by direction, so the mean is
 * taken over unit-scale values and scaled back to Int8 at the end.
 */
export function centroidForMembers(
  records: readonly FaceRecord[],
  members: readonly string[],
): Int8Array {
  const byKey = facesByKey(records);
  const vectors: number[][] = [];

  for (const member of members) {
    const embedding = byKey.get(member)?.embedding;

    if (embedding !== undefined && embedding.length > 0) {
      vectors.push(embedding);
    }
  }

  if (vectors.length === 0) {
    return new Int8Array(0);
  }

  // Only descriptors from one model version can be averaged; the most common
  // length wins, ties to the smaller one, mirroring the clustering rule.
  const counts = new Map<number, number>();
  for (const vector of vectors) {
    counts.set(vector.length, (counts.get(vector.length) ?? 0) + 1);
  }

  let length = 0;
  let best = 0;
  for (const [size, count] of counts) {
    if (count > best || (count === best && size < length)) {
      length = size;
      best = count;
    }
  }

  const sums = new Float64Array(length);
  let used = 0;

  for (const vector of vectors) {
    if (vector.length !== length) {
      continue;
    }
    for (let index = 0; index < length; index += 1) {
      sums[index] += vector[index] / 127;
    }
    used += 1;
  }

  const centroid = new Int8Array(length);

  for (let index = 0; index < length; index += 1) {
    const mean = sums[index] / used;
    centroid[index] = Math.max(-127, Math.min(127, Math.round(mean * 127)));
  }

  return centroid;
}

/** One people card: a single cluster, or several clusters merged into one person. */
export type PersonGroup = {
  key: string;
  label: string;
  person?: PersonRecord;
  members: string[];
  photoIds: string[];
  faceCount: number;
};

/**
 * One group per cluster, unless several clusters were merged into the same
 * named person: then they share one card so a merge never duplicates a card.
 */
export function groupPeople(
  clusters: readonly FaceCluster[],
  savedPeople: readonly PersonRecord[],
  records: readonly FaceRecord[],
): PersonGroup[] {
  const groups: PersonGroup[] = [];
  const byPerson = new Map<string, PersonGroup>();

  for (const [position, cluster] of clusters.entries()) {
    const members = memberKeysFor(records, cluster.faces);
    const memberSet = new Set(members);
    let match: PersonRecord | undefined;
    let best = 0;

    for (const person of savedPeople) {
      const overlap = (person.members ?? []).reduce(
        (total, member) => total + (memberSet.has(member) ? 1 : 0),
        0,
      );

      if (overlap > best) {
        match = person;
        best = overlap;
      }
    }

    if (match === undefined) {
      groups.push({
        key: `cluster-${cluster.faces[0] ?? position}`,
        label: `Person ${position + 1}`,
        members,
        photoIds: [...cluster.photoIds],
        faceCount: cluster.faces.length,
      });
      continue;
    }

    let group = byPerson.get(match.id);

    if (group === undefined) {
      group = {
        key: match.id,
        label: match.name.trim() === "" ? `Person ${position + 1}` : match.name,
        person: match,
        members: [],
        photoIds: [],
        faceCount: 0,
      };
      byPerson.set(match.id, group);
      groups.push(group);
    }

    for (const member of members) {
      if (!group.members.includes(member)) {
        group.members.push(member);
      }
    }
    for (const photoId of cluster.photoIds) {
      if (!group.photoIds.includes(photoId)) {
        group.photoIds.push(photoId);
      }
    }
    group.faceCount += cluster.faces.length;
  }

  return groups;
}

/**
 * Reads the photo id from a member face key (`${photoId}#${faceIndex}`).
 * The index is the last `#`-separated numeric segment, so photo ids that
 * themselves contain `#` survive; a key without an index is taken verbatim.
 */
export function photoIdOf(member: string): string {
  const separator = member.lastIndexOf("#");

  if (separator <= 0) {
    return member;
  }

  return /^\d+$/.test(member.slice(separator + 1)) ? member.slice(0, separator) : member;
}

/**
 * Photo ids matching the selected people: every photo when nothing is
 * selected, one person's photos for a single selection, and only photos that
 * contain all selected people for two or more.
 *
 * Unknown person ids (a merged or deleted person left over in the selection)
 * are ignored instead of hiding the whole library. Results follow the record
 * order and only contain photos that still exist in `records`.
 */
export function photosForPeople(
  records: readonly FaceRecord[],
  people: readonly PersonRecord[],
  selectedIds: readonly string[],
): string[] {
  const photoIds = [...new Set(records.map((record) => record.photoId))];

  if (selectedIds.length === 0) {
    return photoIds;
  }

  const byId = new Map(people.map((person) => [person.id, person]));
  const selected = [...new Set(selectedIds)]
    .map((id) => byId.get(id))
    .filter((person): person is PersonRecord => person !== undefined);

  // Nothing known is selected: behave like an empty selection.
  if (selected.length === 0) {
    return photoIds;
  }

  const memberPhotos = selected.map((person) => new Set((person.members ?? []).map(photoIdOf)));

  return photoIds.filter((photoId) => memberPhotos.every((photos) => photos.has(photoId)));
}
