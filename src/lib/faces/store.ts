import type { DBSchema } from "idb";

import { openLocalDb } from "../db";
import type { FaceBox } from "./worker";

/** One photo's detected faces; keyed by the same id as the photo index entry. */
export type FaceRecord = {
  photoId: string;
  runId: string;
  faces: FaceBox[];
  createdAt: number;
};

/** A named person cluster; the centroid is an Int8-quantized descriptor. */
export type PersonRecord = {
  id: string;
  name: string;
  centroid: Int8Array;
  /** Face keys (`${photoId}#${faceIndex}`) grouped under this person; keeps naming and merging stable. */
  members?: string[];
  updatedAt: number;
};

/** Schema owned by the faces slice; stores owned by other slices are opaque here. */
type FacesDb = DBSchema & {
  faces: { key: string; value: FaceRecord; indexes: { byRun: string } };
  people: { key: string; value: PersonRecord };
};

/** Writes face records in one readwrite transaction, replacing records per photo id. */
export async function putFaces(records: readonly FaceRecord[]): Promise<void> {
  const db = await openLocalDb<FacesDb>();
  try {
    const tx = db.transaction("faces", "readwrite");
    await Promise.all(records.map((record) => tx.store.put(record)));
    await tx.done;
  } finally {
    db.close();
  }
}

/** Returns every stored face record. */
export async function allFaces(): Promise<FaceRecord[]> {
  const db = await openLocalDb<FacesDb>();
  try {
    return await db.getAll("faces");
  } finally {
    db.close();
  }
}

/** Writes one person, creating it or replacing the existing record with the same id. */
export async function putPerson(record: PersonRecord): Promise<void> {
  const db = await openLocalDb<FacesDb>();
  try {
    const tx = db.transaction("people", "readwrite");
    await tx.store.put(record);
    await tx.done;
  } finally {
    db.close();
  }
}

/** Returns every stored person. */
export async function allPeople(): Promise<PersonRecord[]> {
  const db = await openLocalDb<FacesDb>();
  try {
    return await db.getAll("people");
  } finally {
    db.close();
  }
}

/** Deletes one person grouping; stored photos and faces are untouched. */
export async function deletePerson(id: string): Promise<void> {
  const db = await openLocalDb<FacesDb>();
  try {
    const tx = db.transaction("people", "readwrite");
    await tx.store.delete(id);
    await tx.done;
  } finally {
    db.close();
  }
}
