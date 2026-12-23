import type { sortArchive } from "../archive/sort";
import type { CorrectionInsight } from "../categories/insights";
import type { openCategoryStore } from "../categories/store";
import type { FaceQueueDeps, FaceProgress } from "../faces/queue";
import type { allIndexedPhotos, putIndexedPhotos } from "../library/store";
import type { IndexedPhoto } from "../library/types";
import type { createEngine } from "../model/engine";
import type { openReviewStore } from "../review/store";
import type { SorterSnapshot } from "../sorter/controller";
import type { SyncClient } from "../sync/client";
import type { createSyncController, RunStatus } from "../sync/controller";
import type { openStore } from "../sync/store";
import type { SyncRun } from "../sync/types";
import type { clearSharedFiles, readSharedFiles } from "./share";

export const DEFAULT_LABELS = [
  "people",
  "food",
  "animals",
  "nature",
  "documents",
  "screenshots",
  "transport",
];

export const SYNC_PREF_KEY = "photo-sorter-sync-enabled";
// The server sets this readable hint; better-auth's real session cookie is
// HttpOnly and invisible to document.cookie. It only gates the session lookup.
export const SESSION_COOKIE = "photo-sorter-session=1";

export type AppAccountSnapshot = {
  email: string | null;
  syncEnabled: boolean;
  busy: boolean;
  error: string | null;
};

export type AppSnapshot = {
  labelsText: string;
  sorter: SorterSnapshot & { detectFaces: boolean; faces: FaceProgress };
  account: AppAccountSnapshot;
  syncNotice: string | null;
  recordError: string | null;
  runs: SyncRun[];
  runStatuses: Record<string, RunStatus>;
  historyBusy: boolean;
  reviewPending: number;
  insights: CorrectionInsight[];
};

type AuthError = { error?: { message?: string } | null };

export type AuthResult = AuthError & { data?: { user?: { email?: string | null } } | null };

export type AuthDeletionResult = AuthError & { data?: unknown };

/** The subset of better-auth's client that App actually calls. */
export type AuthClientLike = {
  getSession(): Promise<AuthResult>;
  signIn: {
    email(input: { email: string; password: string }): Promise<AuthResult>;
  };
  signUp: {
    email(input: { email: string; password: string; name: string }): Promise<AuthResult>;
  };
  signOut(): Promise<unknown>;
  deleteUser(input: { password: string }): Promise<AuthDeletionResult>;
};

/** Injectable share-inbox helpers; the controller defaults to Cache Storage. */
export type SharedFileDeps = {
  readSharedFiles?: typeof readSharedFiles;
  clearSharedFiles?: typeof clearSharedFiles;
};

export type AppControllerDeps = SharedFileDeps & {
  authClient: AuthClientLike;
  syncClient: SyncClient;
  createEngine: typeof createEngine;
  sortArchive: typeof sortArchive;
  putIndexedPhotos?: typeof putIndexedPhotos;
  detectFaces?: FaceQueueDeps["detect"];
  putFaces?: FaceQueueDeps["put"];
  /** Injectable for tests; defaults to the real local photo index. */
  allIndexedPhotos?: typeof allIndexedPhotos;
  createUrl: (blob: Blob) => string;
  revokeUrl: (url: string) => void;
  now: () => number;
  uuid: () => string;
  storage: Pick<Storage, "getItem" | "setItem">;
  cookie: () => string;
  openStore: typeof openStore;
  openReviewStore: typeof openReviewStore;
  openCategoryStore: typeof openCategoryStore;
  createSyncController: typeof createSyncController;
  onSnapshot: (snapshot: AppSnapshot) => void;
};

export type AppController = {
  start(): Promise<void>;
  prepareModel(): Promise<void>;
  checkSession(): Promise<void>;
  stop(): void;
  dispose(): void;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  deleteAccount(password: string): Promise<void>;
  setSync(next: boolean): Promise<void>;
  setDetectFaces(next: boolean): void;
  updateLabels(next: string): void;
  handleFiles(files: readonly File[]): Promise<void>;
  consumeSharedFiles(): Promise<number>;
  handleArchive(file: File): Promise<void>;
  deleteRun(run: SyncRun): Promise<void>;
  loadDetails(run: SyncRun): Promise<void>;
  refreshInsights(): Promise<void>;
  loadLibrary(): Promise<IndexedPhoto[]>;
  searchLibrary(query: string): Promise<IndexedPhoto[]>;
  findSimilarPhotos(id: string): Promise<IndexedPhoto[]>;
};

export function emptySorterSnapshot(): SorterSnapshot {
  return {
    items: [],
    pending: 0,
    failure: null,
    progress: null,
    percent: 0,
    loadingModel: false,
    modelReady: false,
    preparingModel: false,
    archiveProgress: null,
    archivePercent: 0,
    etaSeconds: null,
    archiveRows: [],
    archiveLiveCounts: { sorted: 0, skipped: 0, errors: 0, review: 0 },
    archiveResult: null,
    archiveBusy: false,
    busy: false,
  };
}

/** Initial view state, shared by the component and the controller. */
export function emptyAppSnapshot(): AppSnapshot {
  return {
    labelsText: DEFAULT_LABELS.join("\n"),
    sorter: {
      ...emptySorterSnapshot(),
      detectFaces: false,
      faces: { done: 0, total: 0, skipped: 0, error: null },
    },
    account: { email: null, syncEnabled: false, busy: false, error: null },
    syncNotice: null,
    recordError: null,
    runs: [],
    runStatuses: {},
    historyBusy: false,
    reviewPending: 0,
    insights: [],
  };
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
