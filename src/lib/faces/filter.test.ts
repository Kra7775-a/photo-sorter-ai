import { describe, expect, test } from "bun:test";

import {
  centroidForMembers,
  groupPeople,
  memberKeysFor,
  photoIdOf,
  photosForPeople,
} from "./filter";
import type { FaceRecord, PersonRecord } from "./store";
import type { FaceBox } from "./worker";

const face = (embedding: readonly number[] = [127, 0]): FaceBox => ({
  box: { x: 0, y: 0, width: 10, height: 10 },
  score: 0.9,
  embedding: [...embedding],
});

const record = (photoId: string, faces = 1): FaceRecord => ({
  photoId,
  runId: "run-1",
  faces: Array.from({ length: faces }, () => face()),
  createdAt: 1,
});

const person = (id: string, ...members: string[]): PersonRecord => ({
  id,
  name: id,
  centroid: Int8Array.from([127, 0]),
  members,
  updatedAt: 1,
});

const records = [record("p1"), record("p2"), record("p3"), record("p4", 2), record("p5")];

const people = [
  person("me", "p1#0", "p2#0", "p4#0"),
  person("son", "p3#0", "p4#1"),
  person("friend", "p5#0"),
];

describe("photosForPeople", () => {
  test("returns every photo id when nothing is selected", () => {
    expect(photosForPeople(records, people, [])).toEqual(["p1", "p2", "p3", "p4", "p5"]);
    // Records without faces still count: they are library photos with no person.
    expect(photosForPeople([record("empty", 0)], people, [])).toEqual(["empty"]);
    expect(photosForPeople([], people, [])).toEqual([]);
  });

  test("returns the photos of one selected person", () => {
    expect(photosForPeople(records, people, ["me"])).toEqual(["p1", "p2", "p4"]);
    expect(photosForPeople(records, people, ["son"])).toEqual(["p3", "p4"]);
  });

  test("returns only photos containing every selected person", () => {
    expect(photosForPeople(records, people, ["me", "son"])).toEqual(["p4"]);
    // Order follows the records, not the selection.
    expect(photosForPeople(records, people, ["son", "me"])).toEqual(["p4"]);
    // A third person excludes the shared photo.
    expect(photosForPeople(records, people, ["me", "son", "friend"])).toEqual([]);
  });

  test("ignores unknown person ids instead of hiding every photo", () => {
    // A merged or deleted person can leave a stale id behind.
    expect(photosForPeople(records, people, ["missing"])).toEqual(["p1", "p2", "p3", "p4", "p5"]);
    expect(photosForPeople(records, people, ["me", "missing"])).toEqual(["p1", "p2", "p4"]);
  });

  test("counts a repeated selection once", () => {
    expect(photosForPeople(records, people, ["me", "me"])).toEqual(["p1", "p2", "p4"]);
  });

  test("keeps only photo ids that still exist in the records", () => {
    const stale = [person("gone", "p1#0", "deleted-photo#0")];

    expect(photosForPeople(records, stale, ["gone"])).toEqual(["p1"]);
  });
});

describe("memberKeysFor", () => {
  test("maps flattened face indices to photo-local member keys", () => {
    // p4 has two faces, so global index 3 and 4 are p4#0 and p4#1.
    expect(memberKeysFor(records, [0, 3, 4])).toEqual(["p1#0", "p4#0", "p4#1"]);
    expect(memberKeysFor(records, [])).toEqual([]);
    expect(memberKeysFor(records, [99])).toEqual([]);
  });
});

describe("photoIdOf", () => {
  test("strips only the trailing face index", () => {
    expect(photoIdOf("p1#0")).toBe("p1");
    expect(photoIdOf("a#b#2")).toBe("a#b");
    expect(photoIdOf("plain")).toBe("plain");
  });
});

describe("centroidForMembers", () => {
  test("averages the member descriptors and quantizes them to Int8", () => {
    const two = [record("a"), record("b")];
    two[0] = { ...two[0], faces: [face([127, 0])] };
    two[1] = { ...two[1], faces: [face([0, 127])] };

    // Mean of the two unit directions, scaled back to signed bytes.
    expect(Int8Array.from(centroidForMembers(two, ["a#0", "b#0"]))).toEqual(
      Int8Array.from([64, 64]),
    );
  });

  test("skips unknown members and returns an empty centroid without faces", () => {
    expect(centroidForMembers(records, ["missing#0"])).toEqual(Int8Array.from([]));
    expect(Int8Array.from(centroidForMembers(records, ["p1#0"]))).toEqual(Int8Array.from([127, 0]));
  });
});

describe("groupPeople", () => {
  const clusters = [
    { faces: [0, 1], photoIds: ["p1", "p2"] },
    { faces: [2], photoIds: ["p3"] },
  ];
  const allRecords = [record("p1"), record("p2"), record("p3")];

  test("matches clusters to the person sharing their members", () => {
    const groups = groupPeople(
      clusters,
      [person("me", "p1#0", "p2#0"), person("son", "p3#0")],
      allRecords,
    );

    expect(groups.map((group) => group.label)).toEqual(["me", "son"]);
    expect(groups.map((group) => group.photoIds)).toEqual([["p1", "p2"], ["p3"]]);
    expect(groups.map((group) => group.faceCount)).toEqual([2, 1]);
  });

  test("collapses clusters merged into one person and keeps every member", () => {
    const groups = groupPeople(clusters, [person("family", "p1#0", "p2#0", "p3#0")], allRecords);

    expect(groups).toHaveLength(1);
    expect(groups[0]?.label).toBe("family");
    expect(groups[0]?.members).toEqual(["p1#0", "p2#0", "p3#0"]);
    expect(groups[0]?.photoIds).toEqual(["p1", "p2", "p3"]);
    expect(groups[0]?.faceCount).toBe(3);
  });

  test("labels unmatched clusters Person N in cluster order", () => {
    const groups = groupPeople(clusters, [], allRecords);

    expect(groups.map((group) => group.label)).toEqual(["Person 1", "Person 2"]);
    expect(groups.map((group) => group.key)).toEqual(["cluster-0", "cluster-2"]);
  });
});
