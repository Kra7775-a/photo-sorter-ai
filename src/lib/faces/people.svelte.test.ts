import { beforeEach, describe, expect, mock, spyOn, test } from "bun:test";

import type { IndexedPhoto } from "../library/types";
import type { FaceCluster } from "./cluster";
import type { FaceRecord, PersonRecord } from "./store";

type Search = { run: (records: readonly FaceRecord[]) => Promise<FaceCluster[]>; dispose(): void };

const state = {
  faces: [] as FaceRecord[],
  people: [] as PersonRecord[],
  search: null as Search | null,
  searches: [] as Search[],
  searchRuns: 0,
  putError: null as Error | null,
  deleteError: null as Error | null,
};

let searchRun: (records: readonly FaceRecord[]) => Promise<FaceCluster[]>;
let searchDispose: () => void;

await mock.module("./cluster-client", () => ({
  createFaceClusterSearch: () => {
    const search: Search = {
      run: (records) => {
        state.searchRuns += 1;
        return searchRun(records);
      },
      dispose: () => searchDispose(),
    };
    state.searches.push(search);
    state.search = search;
    return search;
  },
}));

const putPerson = mock(async (_record: PersonRecord) => {
  if (state.putError) {
    throw state.putError;
  }
});
const deletePerson = mock(async (_id: string) => {
  if (state.deleteError) {
    throw state.deleteError;
  }
});

await mock.module("./store", () => ({
  allFaces: async () => state.faces,
  allPeople: async () => state.people,
  putPerson: (record: PersonRecord) => putPerson(record),
  deletePerson: (id: string) => deletePerson(id),
}));

const { createPeopleView } = await import("./people.svelte");

const faceRecord = (photoId: string, embedding: readonly number[] = [127, 0]): FaceRecord => ({
  photoId,
  runId: "run-1",
  faces: [{ box: { x: 0, y: 0, width: 10, height: 10 }, score: 0.9, embedding: [...embedding] }],
  createdAt: 1,
});

const person = (
  id: string,
  name: string,
  members: string[] = [],
  centroid: number[] = [127, 0],
): PersonRecord => ({
  id,
  name,
  members,
  centroid: new Int8Array(centroid),
  updatedAt: 1,
});

const photo = (id: string, thumbnail = false): IndexedPhoto => ({
  id,
  runId: "run-1",
  source: `${id}.jpg`,
  archivedName: `nature/${id}.jpg`,
  category: "nature",
  status: "sorted",
  score: 0.9,
  embedding: new Int8Array([1]),
  createdAt: 1,
  ...(thumbnail ? { thumbnail: new Blob(["x"]) } : {}),
});

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  state.faces = [];
  state.people = [];
  state.search = null;
  state.searches = [];
  state.searchRuns = 0;
  state.putError = null;
  state.deleteError = null;
  searchRun = async () => [];
  searchDispose = () => {};
  putPerson.mockClear();
  deletePerson.mockClear();
});

describe("createPeopleView", () => {
  test("starts empty and disabled", () => {
    const view = createPeopleView(() => [photo("p1")]);

    expect(view.enabled).toBe(false);
    expect(view.clustering).toBe(false);
    expect(view.error).toBeNull();
    expect(view.groups).toEqual([]);
    expect(view.named).toEqual([]);
    expect(view.selected).toEqual([]);
    expect([...view.photoIds]).toEqual([]);
    expect(view.previewIds).toEqual([]);
    expect(state.searches).toHaveLength(1);
    view.dispose();
  });

  test("loads faces, groups clusters and derives named, photoIds and previewIds", async () => {
    state.faces = [faceRecord("p1"), faceRecord("p2", [0, 127])];
    state.people = [person("alice", " Alice ", ["p1#0"])];
    searchRun = async () => [{ faces: [0, 1], photoIds: ["p1", "p2"] }];

    const view = createPeopleView(() => [photo("p1", true), photo("p2")]);
    view.toggle();
    await flush();

    expect(view.enabled).toBe(true);
    expect(view.clustering).toBe(false);
    expect(view.error).toBeNull();
    expect(view.groups).toHaveLength(1);
    expect(view.groups[0].label).toBe(" Alice ");
    expect(view.named.map((p) => p.name)).toEqual([" Alice "]);
    expect([...view.photoIds]).toEqual(["p1", "p2"]);
    expect(view.previewIds).toEqual(["p1"]);
    expect(state.searchRuns).toBe(1);
    view.dispose();
  });

  test("skips clustering when there are no face records", async () => {
    searchRun = async () => {
      throw new Error("should not run");
    };

    const view = createPeopleView(() => []);
    view.toggle();
    await flush();

    expect(view.groups).toEqual([]);
    expect(view.clustering).toBe(false);
    expect(view.error).toBeNull();
    view.dispose();
  });

  test("ignores a stale load after hiding the panel", async () => {
    let resolveSearch!: (clusters: FaceCluster[]) => void;
    state.faces = [faceRecord("p1")];
    searchRun = () => new Promise<FaceCluster[]>((resolve) => (resolveSearch = resolve));

    const view = createPeopleView(() => [photo("p1")]);
    view.toggle();
    await flush();
    expect(view.clustering).toBe(true);

    view.toggle();
    expect(view.enabled).toBe(false);
    expect(view.clustering).toBe(false);
    expect(view.groups).toEqual([]);

    resolveSearch([{ faces: [0], photoIds: ["p1"] }]);
    await flush();
    expect(view.clustering).toBe(false);
    expect(view.groups).toEqual([]);
    view.dispose();
  });

  test("ignores a superseded clustering run", async () => {
    const pending: Array<(clusters: FaceCluster[]) => void> = [];
    state.faces = [faceRecord("p1")];
    searchRun = () => new Promise<FaceCluster[]>((resolve) => pending.push(resolve));

    const view = createPeopleView(() => [photo("p1")]);
    view.toggle();
    await flush();
    view.toggle();
    view.toggle();
    await flush();

    expect(pending).toHaveLength(2);
    pending[0]([{ faces: [0], photoIds: ["p1"] }]);
    await flush();
    expect(view.groups).toEqual([]);

    pending[1]([{ faces: [0], photoIds: ["p1"] }]);
    await flush();
    expect(view.groups).toHaveLength(1);
    view.dispose();
  });

  test("reports clustering errors from Error and non-Error values", async () => {
    state.faces = [faceRecord("p1")];
    searchRun = async () => {
      throw new Error("worker died");
    };

    const view = createPeopleView(() => []);
    view.toggle();
    await flush();
    expect(view.error).toBe("Could not group faces: worker died");
    expect(view.groups).toEqual([]);
    expect(view.clustering).toBe(false);

    searchRun = async () => {
      throw "broken";
    };
    view.toggle();
    view.toggle();
    await flush();
    expect(view.error).toBe("Could not group faces: broken");
    view.dispose();
  });

  test("toggles people selection and intersects photo ids", async () => {
    state.faces = [faceRecord("p1"), faceRecord("p2", [0, 127]), faceRecord("p3", [64, 64])];
    state.people = [person("a", "A", ["p1#0", "p2#0"]), person("b", "B", ["p2#0", "p3#0"])];
    searchRun = async () => [{ faces: [0, 1, 2], photoIds: ["p1", "p2", "p3"] }];

    const view = createPeopleView(() => [photo("p1"), photo("p2"), photo("p3")]);
    view.toggle();
    await flush();

    view.togglePerson("a");
    expect(view.selected).toEqual(["a"]);
    expect([...view.photoIds]).toEqual(["p1", "p2"]);

    view.togglePerson("b");
    expect(view.selected).toEqual(["a", "b"]);
    expect([...view.photoIds]).toEqual(["p2"]);

    view.togglePerson("a");
    expect(view.selected).toEqual(["b"]);
    expect([...view.photoIds]).toEqual(["p2", "p3"]);

    view.clearSelection();
    expect(view.selected).toEqual([]);
    expect([...view.photoIds]).toEqual(["p1", "p2", "p3"]);
    view.dispose();
  });

  test("targets excludes the current person and preview picks the first cached url", async () => {
    state.faces = [faceRecord("p1"), faceRecord("p2")];
    state.people = [person("a", "A", ["p1#0"]), person("b", "B", ["p2#0"]), person("c", "  ", [])];
    searchRun = async () => [{ faces: [0, 1], photoIds: ["p1", "p2"] }];

    const view = createPeopleView(() => [photo("p1"), photo("p2")]);
    view.toggle();
    await flush();

    expect(view.targets(view.groups[0])).toEqual([{ id: "b", name: "B" }]);
    expect(view.preview(view.groups[0], { p2: "url-p2" })).toBe("url-p2");
    expect(view.preview(view.groups[0], {})).toBeUndefined();
    view.dispose();
  });

  test("rename skips unchanged names and otherwise writes a person", async () => {
    const now = spyOn(Date, "now").mockReturnValue(42);
    const uuid = spyOn(crypto, "randomUUID").mockReturnValue(
      "00000000-0000-4000-8000-000000000001",
    );
    state.faces = [faceRecord("p1")];
    state.people = [person("a", "A", ["p1#0"])];
    searchRun = async () => [{ faces: [0], photoIds: ["p1"] }];

    try {
      const view = createPeopleView(() => [photo("p1")]);
      view.toggle();
      await flush();

      await view.rename(view.groups[0], " A ");
      expect(putPerson).not.toHaveBeenCalled();

      await view.rename(view.groups[0], " Renamed ");
      expect(uuid).not.toHaveBeenCalled();
      expect(putPerson).toHaveBeenCalledWith({
        id: "a",
        name: "Renamed",
        members: ["p1#0"],
        centroid: new Int8Array([127, 0]),
        updatedAt: 42,
      });
      expect(view.named.map((p) => p.name)).toEqual(["Renamed"]);

      await view.rename(view.groups[0], "Again");
      expect(putPerson).toHaveBeenLastCalledWith(
        expect.objectContaining({ id: "a", name: "Again" }),
      );
      expect(view.named).toHaveLength(1);
      view.dispose();
    } finally {
      now.mockRestore();
      uuid.mockRestore();
    }
  });

  test("naming an unnamed cluster creates a person with a new id", async () => {
    const now = spyOn(Date, "now").mockReturnValue(99);
    const uuid = spyOn(crypto, "randomUUID").mockReturnValue(
      "00000000-0000-4000-8000-000000000002",
    );
    state.faces = [faceRecord("p1")];
    searchRun = async () => [{ faces: [0], photoIds: ["p1"] }];

    try {
      const view = createPeopleView(() => [photo("p1")]);
      view.toggle();
      await flush();
      await view.rename(view.groups[0], "Bob");

      expect(uuid).toHaveBeenCalledTimes(1);
      expect(putPerson).toHaveBeenCalledWith({
        id: "00000000-0000-4000-8000-000000000002",
        name: "Bob",
        members: ["p1#0"],
        centroid: new Int8Array([127, 0]),
        updatedAt: 99,
      });
      expect(view.groups[0].label).toBe("Bob");
      view.dispose();
    } finally {
      now.mockRestore();
      uuid.mockRestore();
    }
  });

  test("rename reports write errors", async () => {
    state.faces = [faceRecord("p1")];
    searchRun = async () => [{ faces: [0], photoIds: ["p1"] }];
    state.putError = new Error("quota");

    const view = createPeopleView(() => [photo("p1")]);
    view.toggle();
    await flush();
    await view.rename(view.groups[0], "Ada");

    expect(view.error).toBe("Could not group faces: quota");
    view.dispose();
  });

  test("merge ignores unknown or identical targets", async () => {
    state.faces = [faceRecord("p1")];
    state.people = [person("a", "A", ["p1#0"])];
    searchRun = async () => [{ faces: [0], photoIds: ["p1"] }];

    const view = createPeopleView(() => [photo("p1")]);
    view.toggle();
    await flush();

    await view.merge(view.groups[0], "missing");
    await view.merge(view.groups[0], "a");
    expect(putPerson).not.toHaveBeenCalled();
    view.dispose();
  });

  test("merge combines members, deletes the old grouping and cleans the selection", async () => {
    const now = spyOn(Date, "now").mockReturnValue(77);
    state.faces = [faceRecord("p1"), faceRecord("p2", [0, 127])];
    state.people = [person("a", "A", ["p1#0"]), person("b", "B", ["p2#0"])];
    searchRun = async () => [
      { faces: [0], photoIds: ["p1"] },
      { faces: [1], photoIds: ["p2"] },
    ];

    try {
      const view = createPeopleView(() => [photo("p1"), photo("p2")]);
      view.toggle();
      await flush();
      view.togglePerson("a");
      view.togglePerson("b");

      const group = view.groups.find((g) => g.person?.id === "a");
      expect(group).toBeDefined();
      await view.merge(group!, "b");

      expect(putPerson).toHaveBeenCalledTimes(1);
      expect(putPerson).toHaveBeenCalledWith({
        id: "b",
        name: "B",
        members: ["p2#0", "p1#0"],
        centroid: new Int8Array([64, 64]),
        updatedAt: 77,
      });
      expect(deletePerson).toHaveBeenCalledWith("a");
      expect(view.selected).toEqual(["b"]);
      expect(view.groups).toHaveLength(1);
      expect(view.groups[0].label).toBe("B");
      expect(view.groups[0].photoIds).toEqual(["p1", "p2"]);
      expect(view.named.map((p) => p.id)).toEqual(["b"]);
      view.dispose();
    } finally {
      now.mockRestore();
    }
  });

  test("merge reports write errors", async () => {
    state.faces = [faceRecord("p1"), faceRecord("p2")];
    state.people = [person("a", "A", ["p1#0"]), person("b", "B", ["p2#0"])];
    searchRun = async () => [
      { faces: [0], photoIds: ["p1"] },
      { faces: [1], photoIds: ["p2"] },
    ];
    state.deleteError = new Error("delete failed");

    const view = createPeopleView(() => [photo("p1"), photo("p2")]);
    view.toggle();
    await flush();

    const group = view.groups.find((g) => g.person?.id === "a");
    await view.merge(group!, "b");
    expect(view.error).toBe("Could not group faces: delete failed");
    view.dispose();
  });

  test("remove deletes the grouping, drops its clusters and clears selection", async () => {
    state.faces = [faceRecord("p1"), faceRecord("p2")];
    state.people = [person("a", "A", ["p1#0"])];
    searchRun = async () => [
      { faces: [0], photoIds: ["p1"] },
      { faces: [1], photoIds: ["p2"] },
    ];

    const view = createPeopleView(() => [photo("p1"), photo("p2")]);
    view.toggle();
    await flush();
    view.togglePerson("a");

    await view.remove(view.groups[0]);
    expect(deletePerson).toHaveBeenCalledWith("a");
    expect(view.selected).toEqual([]);
    expect(view.named).toEqual([]);
    expect(view.groups).toHaveLength(1);
    expect(view.groups[0].photoIds).toEqual(["p2"]);
    view.dispose();
  });

  test("remove drops unnamed clusters and reports delete errors", async () => {
    state.faces = [faceRecord("p1")];
    searchRun = async () => [{ faces: [0], photoIds: ["p1"] }];

    const view = createPeopleView(() => [photo("p1")]);
    view.toggle();
    await flush();

    await view.remove(view.groups[0]);
    expect(deletePerson).not.toHaveBeenCalled();
    expect(view.groups).toEqual([]);

    state.people = [person("a", "A", ["p1#0"])];
    view.toggle();
    view.toggle();
    await flush();
    state.deleteError = new Error("locked");
    await view.remove(view.groups[0]);
    expect(view.error).toBe("Could not group faces: locked");
    view.dispose();
  });

  test("dispose terminates the cluster search", () => {
    let disposed = 0;
    searchDispose = () => {
      disposed += 1;
    };

    const view = createPeopleView(() => []);
    view.dispose();
    expect(disposed).toBe(1);
    view.dispose();
    expect(disposed).toBe(2);
  });
});
