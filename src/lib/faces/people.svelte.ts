import type { IndexedPhoto } from "../library/types";
import type { FaceCluster } from "./cluster";
import { createFaceClusterSearch } from "./cluster-client";
import {
  centroidForMembers,
  groupPeople,
  memberKeysFor,
  photosForPeople,
  type PersonGroup,
} from "./filter";
import {
  allFaces,
  allPeople,
  deletePerson,
  putPerson,
  type FaceRecord,
  type PersonRecord,
} from "./store";

export type MergeTarget = { id: string; name: string };

/**
 * Reactive state and actions of the library's People panel. Kept out of the
 * page so the view stays a thin template and the grouping rules stay testable.
 */
export type PeopleView = {
  readonly enabled: boolean;
  readonly clustering: boolean;
  readonly error: string | null;
  readonly groups: PersonGroup[];
  readonly named: PersonRecord[];
  readonly selected: string[];
  /** Photo ids matching the selected people; every id when nothing is selected. */
  readonly photoIds: Set<string>;
  /** Representative photo ids whose thumbnails must stay cached. */
  readonly previewIds: string[];
  toggle(): void;
  togglePerson(id: string): void;
  clearSelection(): void;
  targets(group: PersonGroup): MergeTarget[];
  preview(
    group: PersonGroup,
    urls: Readonly<Record<string, string | undefined>>,
  ): string | undefined;
  rename(group: PersonGroup, name: string): Promise<void>;
  merge(group: PersonGroup, targetId: string): Promise<void>;
  remove(group: PersonGroup): Promise<void>;
  dispose(): void;
};

/** Groups every stored face in the cluster worker and names the clusters. */
export function createPeopleView(photos: () => readonly IndexedPhoto[]): PeopleView {
  const search = createFaceClusterSearch();

  let enabled = $state(false);
  let faceRecords = $state.raw<FaceRecord[]>([]);
  let people = $state.raw<PersonRecord[]>([]);
  let clusters = $state.raw<FaceCluster[]>([]);
  let clustering = $state(false);
  let error = $state<string | null>(null);
  let selected = $state.raw<string[]>([]);
  let run = 0;
  let peopleRun = 0;

  const photosById = $derived(new Map(photos().map((photo) => [photo.id, photo])));
  const groups = $derived.by(() => groupPeople(clusters, people, faceRecords));
  const named = $derived(people.filter((person) => person.name.trim() !== ""));
  const photoIds = $derived(new Set(photosForPeople(faceRecords, people, selected)));
  const previewIds = $derived(
    groups
      .map((group) => group.photoIds.find((id) => photosById.get(id)?.thumbnail !== undefined))
      .filter((id): id is string => id !== undefined),
  );

  function failure(error_: unknown): string {
    return `Could not group faces: ${error_ instanceof Error ? error_.message : String(error_)}`;
  }

  /** Best-effort read of saved names so event badges work before the panel opens. */
  async function loadPeople(): Promise<void> {
    peopleRun += 1;
    const current = peopleRun;

    try {
      const saved = await allPeople();
      if (current === peopleRun) {
        people = saved;
      }
    } catch {
      // Opening the panel reports load errors; names are optional elsewhere.
    }
  }

  async function load(): Promise<void> {
    run += 1;
    peopleRun += 1;
    const current = run;
    clustering = true;
    error = null;

    try {
      const [records, saved] = await Promise.all([allFaces(), allPeople()]);

      if (current !== run) {
        return;
      }

      faceRecords = records;
      people = saved;

      if (records.length === 0) {
        clusters = [];
        return;
      }

      const found = await search.run(records);

      if (current !== run) {
        return;
      }

      clusters = found;
    } catch (error_) {
      if (current !== run) {
        return;
      }

      clusters = [];
      error = failure(error_);
    } finally {
      if (current === run) {
        clustering = false;
      }
    }
  }

  async function rename(group: PersonGroup, name: string): Promise<void> {
    const trimmed = name.trim();

    if (group.person?.name === trimmed) {
      return;
    }

    const record: PersonRecord = {
      id: group.person?.id ?? crypto.randomUUID(),
      name: trimmed,
      centroid: centroidForMembers(faceRecords, group.members),
      members: group.members,
      updatedAt: Date.now(),
    };

    try {
      await putPerson(record);
      people = [...people.filter((person) => person.id !== record.id), record];
    } catch (error_) {
      error = failure(error_);
    }
  }

  async function merge(group: PersonGroup, targetId: string): Promise<void> {
    const target = people.find((person) => person.id === targetId);

    if (target === undefined || target.id === group.person?.id) {
      return;
    }

    const members = [...new Set([...(target.members ?? []), ...group.members])];
    const merged: PersonRecord = {
      ...target,
      members,
      centroid: centroidForMembers(faceRecords, members),
      updatedAt: Date.now(),
    };

    try {
      await putPerson(merged);

      if (group.person !== undefined) {
        await deletePerson(group.person.id);
      }

      people = [
        ...people.filter((person) => person.id !== merged.id && person.id !== group.person?.id),
        merged,
      ];
      selected = selected.filter((id) => id !== group.person?.id);
    } catch (error_) {
      error = failure(error_);
    }
  }

  async function remove(group: PersonGroup): Promise<void> {
    try {
      if (group.person !== undefined) {
        await deletePerson(group.person.id);
        people = people.filter((person) => person.id !== group.person?.id);
        selected = selected.filter((id) => id !== group.person?.id);
      }
      // Drop every cluster that belongs to this group so its card disappears.
      const memberSet = new Set(group.members);
      clusters = clusters.filter(
        (cluster) =>
          !memberKeysFor(faceRecords, cluster.faces).every((member) => memberSet.has(member)),
      );
    } catch (error_) {
      error = failure(error_);
    }
  }

  void loadPeople();

  return {
    remove,
    get enabled() {
      return enabled;
    },
    get clustering() {
      return clustering;
    },
    get error() {
      return error;
    },
    get groups() {
      return groups;
    },
    get named() {
      return named;
    },
    get selected() {
      return selected;
    },
    get photoIds() {
      return photoIds;
    },
    get previewIds() {
      return previewIds;
    },
    toggle() {
      enabled = !enabled;

      if (!enabled) {
        // A pending clustering run must not land after the panel is hidden.
        run += 1;
        clustering = false;
        error = null;
        clusters = [];
        selected = [];
        return;
      }

      void load();
    },
    togglePerson(id) {
      selected = selected.includes(id)
        ? selected.filter((person) => person !== id)
        : [...selected, id];
    },
    clearSelection() {
      selected = [];
    },
    targets(group) {
      return named
        .filter((person) => person.id !== group.person?.id)
        .map(({ id, name }) => ({ id, name }));
    },
    preview(group, urls) {
      for (const photoId of group.photoIds) {
        const url = urls[photoId];

        if (url !== undefined) {
          return url;
        }
      }

      return undefined;
    },
    rename,
    merge,
    dispose() {
      search.dispose();
    },
  };
}
