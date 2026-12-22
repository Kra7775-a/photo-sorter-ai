import { mock } from "bun:test";

import type { CategoryStore } from "../categories/types";
import type { Engine } from "../model/engine";
import type { SyncClient } from "../sync/client";
import type { SyncController, SyncControllerDeps } from "../sync/controller";
import type { SyncStore } from "../sync/store";
import type { SyncRun } from "../sync/types";
import { createAppController } from "./controller";
import type { AppControllerDeps, AppSnapshot, AuthClientLike, SharedFileDeps } from "./types";

export const CLOCK = 1_700_000_000_000;
export const EMAIL = "user@example.com";
const RUN: SyncRun = {
  clientRunId: "run-1",
  sourceName: "holiday.zip",
  createdAt: CLOCK,
  counts: { sorted: 1, skipped: 0, errors: 0 },
  rows: [],
};

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

export function harness(
  initial: {
    storedPref?: boolean;
    storedFaces?: boolean;
    storedLabels?: string;
    cookie?: string;
    sharedInbox?: SharedFileDeps;
  } = {},
) {
  const values = new Map<string, string>();
  if (initial.storedPref === true) {
    values.set("photo-sorter-sync-enabled", "true");
  }
  if (initial.storedFaces === true) {
    values.set("photo-sorter-detect-faces", "true");
  }
  values.set("photo-sorter-labels", initial.storedLabels ?? "");
  let cookie = initial.cookie ?? "";
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  } satisfies Pick<Storage, "getItem" | "setItem">;
  const getSession = mock<AuthClientLike["getSession"]>(async () => ({
    data: { user: { email: EMAIL } },
  }));
  const signInEmail = mock<AuthClientLike["signIn"]["email"]>(async () => ({
    data: { user: { email: EMAIL } },
  }));
  const signUpEmail = mock<AuthClientLike["signUp"]["email"]>(async () => ({
    data: { user: { email: EMAIL } },
  }));
  const signOut = mock<AuthClientLike["signOut"]>(async () => undefined);
  const deleteUser = mock<AuthClientLike["deleteUser"]>(async () => ({}));
  const authClient: AuthClientLike = {
    getSession,
    signIn: { email: signInEmail },
    signUp: { email: signUpEmail },
    signOut,
    deleteUser,
  };
  const pushRun = mock<SyncClient["pushRun"]>(async () => "srv-1");
  const pullRuns = mock<SyncClient["pullRuns"]>(async () => []);
  const getRun = mock<SyncClient["getRun"]>(async (id) => ({
    clientRunId: "run-1",
    sourceName: "holiday.zip",
    createdAt: CLOCK,
    counts: { sorted: 1, skipped: 0, errors: 0 },
    rows: [],
    serverId: id,
  }));
  const deleteRun = mock<SyncClient["deleteRun"]>(async () => undefined);
  const deleteRunByClientId = mock<SyncClient["deleteRunByClientId"]>(async () => undefined);
  const pushSettings = mock<SyncClient["pushSettings"]>(async (settings) => settings);
  const pullSettings = mock<SyncClient["pullSettings"]>(async () => null);
  const syncClient: SyncClient = {
    pushRun,
    pullRuns,
    getRun,
    deleteRun,
    deleteRunByClientId,
    pushSettings,
    pullSettings,
  };
  const closeStore = mock(() => undefined);
  const store: SyncStore = {
    getRuns: async () => [],
    putRuns: async () => undefined,
    deleteRuns: async () => undefined,
    getSettings: async () => null,
    putSettings: async () => undefined,
    getOutbox: async () => [],
    setOutbox: async () => undefined,
    close: closeStore,
  };
  const openStore = mock<AppControllerDeps["openStore"]>(async () => store);
  const recordRun = mock<SyncController["recordRun"]>(async () => undefined);
  const syncDeleteRun = mock<SyncController["deleteRun"]>(async () => undefined);
  const loadDetails = mock<SyncController["loadDetails"]>(async () => undefined);
  const sync: SyncController = {
    load: mock<SyncController["load"]>(async () => undefined),
    recordRun,
    updateSettings: mock<SyncController["updateSettings"]>(async () => undefined),
    queueAll: mock<SyncController["queueAll"]>(async () => undefined),
    stop: mock<SyncController["stop"]>(async () => undefined),
    sync: mock<SyncController["sync"]>(async () => undefined),
    deleteRun: syncDeleteRun,
    loadDetails,
  };
  let syncDeps: SyncControllerDeps | null = null;
  const createSyncController = mock<AppControllerDeps["createSyncController"]>((deps) => {
    syncDeps = deps;
    return sync;
  });
  const classify = mock<Engine["classify"]>(async () => ({ scores: [], ms: 1, embedding: [1, 0] }));
  const classifyBatch = mock<Engine["classifyBatch"]>(async () => []);
  const prepare = mock<Engine["prepare"]>(async () => undefined);
  const embedText = mock<NonNullable<Engine["embedText"]>>(async () => [1, 0]);
  const engineDispose = mock(() => undefined);
  const createEngine = mock<AppControllerDeps["createEngine"]>(() => ({
    classify,
    classifyBatch,
    prepare,
    embedText,
    dispose: engineDispose,
  }));
  const sortArchive = mock<AppControllerDeps["sortArchive"]>(async () => ({
    blob: new Blob(["zip"]),
    fileName: "sorted.zip",
    report: [],
    counts: { sorted: 1, skipped: 0, errors: 0 },
  }));
  const putIndexedPhotos = mock<NonNullable<AppControllerDeps["putIndexedPhotos"]>>(
    async () => undefined,
  );
  const detectFaces = mock<NonNullable<AppControllerDeps["detectFaces"]>>(async () => []);
  const putFaces = mock<NonNullable<AppControllerDeps["putFaces"]>>(async () => undefined);
  const allIndexedPhotos = mock<NonNullable<AppControllerDeps["allIndexedPhotos"]>>(async () => []);
  const corrections = mock<CategoryStore["corrections"]>(async () => []);
  const snapshots: AppSnapshot[] = [];
  const app = createAppController({
    ...initial.sharedInbox,
    authClient,
    syncClient,
    createEngine,
    sortArchive,
    putIndexedPhotos,
    detectFaces,
    putFaces,
    allIndexedPhotos,
    createUrl: (blob) => `blob:${blob.size}`,
    revokeUrl: () => undefined,
    now: () => CLOCK,
    uuid: () => "run-1",
    storage,
    cookie: () => cookie,
    openStore,
    openReviewStore: async () =>
      ({ close: () => undefined }) as Awaited<ReturnType<AppControllerDeps["openReviewStore"]>>,
    openCategoryStore: async () =>
      ({
        all: async () => [],
        corrections,
        close: () => undefined,
      }) as unknown as Awaited<ReturnType<AppControllerDeps["openCategoryStore"]>>,
    createSyncController,
    onSnapshot: (snapshot) => {
      snapshots.push(snapshot);
    },
  });
  const apiCalls = (): number =>
    pushRun.mock.calls.length +
    pullRuns.mock.calls.length +
    getRun.mock.calls.length +
    deleteRun.mock.calls.length +
    deleteRunByClientId.mock.calls.length +
    pushSettings.mock.calls.length +
    pullSettings.mock.calls.length;

  return {
    app,
    sync,
    store,
    closeStore,
    recordRun,
    deleteRun: syncDeleteRun,
    loadDetails,
    syncDeps: () => syncDeps,
    engineDispose,
    classify,
    classifyBatch,
    prepare,
    embedText,
    sortArchive,
    putIndexedPhotos,
    detectFaces,
    putFaces,
    allIndexedPhotos,
    corrections,
    createSyncController,
    openStore,
    signInEmail,
    signUpEmail,
    signOut,
    deleteUser,
    getSession,
    apiCalls,
    values,
    setCookie: (next: string) => {
      cookie = next;
    },
    last(): AppSnapshot {
      const last = snapshots.at(-1);

      if (last === undefined) {
        throw new Error("No snapshot emitted");
      }
      return last;
    },
  };
}

export { RUN };
