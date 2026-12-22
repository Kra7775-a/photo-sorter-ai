/// <reference lib="dom" />
import "fake-indexeddb/auto";
import { afterEach, describe, expect, test } from "bun:test";

import type { DBSchema } from "idb";

import { DB_NAME, openLocalDb } from "../db";
import type { FaceRecord, PersonRecord } from "./store";
import { allFaces, allPeople, deletePerson, putFaces, putPerson } from "./store";
import type { FaceBox } from "./worker";

type FacesDb = DBSchema & {
  faces: { key: string; value: FaceRecord; indexes: { byRun: string } };
};

const face = (x: number): FaceBox => ({
  box: { x, y: 2, width: 30, height: 40 },
  score: 0.9,
  embedding: [0.1, -0.2, 0.3],
});

const faceRecord = (photoId: string, runId: string): FaceRecord => ({
  photoId,
  runId,
  faces: [face(1), face(5)],
  createdAt: 10,
});

const person = (id: string, name: string, centroid: number[]): PersonRecord => ({
  id,
  name,
  centroid: Int8Array.from(centroid),
  updatedAt: 1,
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(new Error("IndexedDB cleanup failed"));
    request.onblocked = () => resolve();
  });
});

describe("faces store", () => {
  test("round-trips face records keyed by photo id", async () => {
    expect(await allFaces()).toEqual([]);

    await putFaces([faceRecord("run-1:nature/a", "run-1"), faceRecord("run-2:city/b", "run-2")]);

    const all = await allFaces();
    expect(all).toHaveLength(2);

    const first = all.find((entry) => entry.photoId === "run-1:nature/a");
    expect(first?.runId).toBe("run-1");
    expect(first?.createdAt).toBe(10);
    expect(first?.faces.map((entry) => entry.box.x)).toEqual([1, 5]);
    expect(first?.faces[0]?.embedding).toEqual([0.1, -0.2, 0.3]);
  });

  test("overwrites the record for the same photo id", async () => {
    await putFaces([faceRecord("run-1:a", "run-1")]);
    await putFaces([{ ...faceRecord("run-1:a", "run-1"), faces: [], createdAt: 20 }]);

    const all = await allFaces();
    expect(all).toHaveLength(1);
    expect(all[0]?.faces).toEqual([]);
    expect(all[0]?.createdAt).toBe(20);
  });

  test("indexes faces by run", async () => {
    await putFaces([
      faceRecord("run-1:a", "run-1"),
      faceRecord("run-1:b", "run-1"),
      faceRecord("run-2:c", "run-2"),
    ]);

    const db = await openLocalDb<FacesDb>();
    try {
      const runOne = await db.getAllFromIndex("faces", "byRun", "run-1");
      expect(runOne.map((entry) => entry.photoId).sort()).toEqual(["run-1:a", "run-1:b"]);
      expect(await db.getAllFromIndex("faces", "byRun", "missing")).toEqual([]);
    } finally {
      db.close();
    }
  });
});

describe("people store", () => {
  test("puts, renames, merges and deletes people", async () => {
    expect(await allPeople()).toEqual([]);

    await putPerson(person("p1", "Me", [10, -20]));
    await putPerson(person("p2", "Son", [3, 4]));

    let all = await allPeople();
    expect(all.map((entry) => entry.name).sort()).toEqual(["Me", "Son"]);
    const me = all.find((entry) => entry.id === "p1");
    expect(Int8Array.from(me?.centroid ?? [])).toEqual(Int8Array.from([10, -20]));

    // Rename keeps the id and centroid.
    await putPerson({ ...person("p1", "Mother", [10, -20]), updatedAt: 2 });
    all = await allPeople();
    expect(all.find((entry) => entry.id === "p1")?.name).toBe("Mother");

    // Merge: the target receives the combined centroid, then the source is dropped.
    await putPerson({ ...person("p1", "Mother", [6, -8]), updatedAt: 3 });
    await deletePerson("p2");
    all = await allPeople();
    expect(all).toHaveLength(1);
    expect(all[0]?.id).toBe("p1");
    expect(Int8Array.from(all[0]?.centroid ?? [])).toEqual(Int8Array.from([6, -8]));

    await deletePerson("p1");
    expect(await allPeople()).toEqual([]);
  });
});
