import { loadHints } from "../categories/hints";
import { loadInsights, type CorrectionInsight } from "../categories/insights";
import { createIndexedSortWriter } from "../library/indexer";
import { putIndexedPhotos } from "../library/store";
import type { LoadProgress } from "../model/protocol";
import { createReviewCapture, type ReviewCapture } from "../review/capture";
import type { ReviewStore } from "../review/store";
import { createSorterController } from "../sorter/controller";
import type { RunStatus, SyncController } from "../sync/controller";
import type { SyncStore } from "../sync/store";
import type { SyncRun, SyncSettings } from "../sync/types";
import { createAuthFlow } from "./auth";
import { createLibraryQueries } from "./library";
import {
  DEFAULT_LABELS,
  SYNC_PREF_KEY,
  emptySorterSnapshot,
  messageOf,
  type AppAccountSnapshot,
  type AppController,
  type AppControllerDeps,
} from "./types";

const LABELS_STORAGE_KEY = "photo-sorter-labels";
const sanitizeLabels = (text: string): string[] =>
  [...new Set(text.split("\n").map((line) => line.trim()))].filter(Boolean);
const readStoredLabels = (storage: AppControllerDeps["storage"]): string[] => {
  const labels = sanitizeLabels(storage.getItem(LABELS_STORAGE_KEY) ?? "");
  return labels.length > 0 ? labels : DEFAULT_LABELS;
};
/**
 * Owns every piece of app state and every side effect. The component only
 * renders snapshots and forwards events, so all of this is testable without
 * a DOM, a worker or a network.
 */
export function createAppController(deps: AppControllerDeps): AppController {
  let labelsText = readStoredLabels(deps.storage).join("\n");
  let sorterSnapshot = emptySorterSnapshot();
  const account: AppAccountSnapshot = { email: null, syncEnabled: false, busy: false, error: null };
  let syncNotice: string | null = null;
  let recordError: string | null = null;
  let runs: SyncRun[] = [];
  let runStatuses: Record<string, RunStatus> = {};
  let historyBusy = false;
  let reviewPending = 0;
  let insights: CorrectionInsight[] = [];
  let sync: SyncController | null = null;
  let syncStore: SyncStore | null = null;
  let reviewStore: ReviewStore | null = null;
  let capture: ReviewCapture | null = null;
  let archiveBlob: Blob | null = null;
  let currentRunId = "";
  const lifecycle = { stopped: false, disposed: false };
  // stop() can run while start() awaits openStore(); the helper keeps the
  // check live so late continuations are ignored.
  const isStopped = (): boolean => lifecycle.stopped;
  let progressSink: ((progress: LoadProgress) => void) | null = null;
  function emit(): void {
    deps.onSnapshot({
      labelsText,
      sorter: sorterSnapshot,
      account: { ...account },
      syncNotice,
      recordError,
      runs,
      runStatuses,
      historyBusy,
      reviewPending,
      insights,
    });
  }
  const labels = (): string[] => sanitizeLabels(labelsText);
  const engine = deps.createEngine({ onProgress: (next) => progressSink?.(next) });
  const archiveWriter = createIndexedSortWriter({
    sort: deps.sortArchive,
    runId: () => currentRunId,
    now: deps.now,
    put: deps.putIndexedPhotos ?? putIndexedPhotos,
    onArchive: (blob) => {
      archiveBlob = blob;
    },
  });
  const sorter = createSorterController({
    prepare: () => engine.prepare(),
    classify: (file, nextLabels, hints) => engine.classify(file, nextLabels, hints),
    classifyBatch: (images, labels, hints) => engine.classifyBatch(images, labels, hints),
    sortArchive: archiveWriter.sort,
    createUrl: deps.createUrl,
    revokeUrl: deps.revokeUrl,
    now: deps.now,
    uuid: deps.uuid,
    setProgressSink: (sink) => {
      progressSink = sink;
    },
    onSnapshot: (next) => {
      sorterSnapshot = next;
      emit();
    },
    onReview: (item) => capture?.onReview(item),
  });
  async function startSyncIfEnabled(): Promise<void> {
    if (account.syncEnabled && account.email !== null) {
      await sync?.queueAll();
      await sync?.sync();
    }
  }

  // A failed local read must not interrupt the sorter or replace prior data.
  const refreshInsights = async (): Promise<void> => {
    try {
      insights = await loadInsights(deps.openCategoryStore);
    } catch {
      return;
    }
    if (!isStopped()) {
      emit();
    }
  };
  const auth = createAuthFlow({
    authClient: deps.authClient,
    cookie: deps.cookie,
    storage: deps.storage,
    account,
    emit,
    isStopped,
    startSyncIfEnabled,
    getSync: () => sync,
    syncPrefKey: SYNC_PREF_KEY,
  });
  const { readSessionOnce, resetSessionLookup } = auth;
  async function start(): Promise<void> {
    const [store, review] = await Promise.all([deps.openStore(), deps.openReviewStore()]);
    syncStore = store;
    reviewStore = review;
    capture = createReviewCapture(review, deps.now);
    if (isStopped()) {
      return;
    }
    await refreshInsights();
    sync = deps.createSyncController({
      store,
      client: deps.syncClient,
      // The only gate for every sync-network call: session AND explicit opt-in.
      canSync: () => account.email !== null && account.syncEnabled,
      onSnapshot: (snapshot) => {
        if (isStopped()) {
          return;
        }
        runs = snapshot.runs;
        runStatuses = snapshot.statuses;
        syncNotice = snapshot.notice;
        emit();
      },
      onSettings: (settings) => {
        if (isStopped()) {
          return;
        }
        labelsText = settings.labels.join("\n");
        deps.storage.setItem(LABELS_STORAGE_KEY, labelsText);
        emit();
      },
      onUnauthorized: () => {
        account.email = null;
        account.syncEnabled = false;
        resetSessionLookup();
        deps.storage.setItem(SYNC_PREF_KEY, "false");
        account.error = "Session expired. Please sign in again.";
        emit();
        void sync?.stop();
      },
    });
    account.syncEnabled = deps.storage.getItem(SYNC_PREF_KEY) === "true";
    emit();
    await sync.load();
    if (isStopped()) {
      return;
    }

    // With sync off there is not even an auth request: zero /api traffic.
    // With a stale "on" flag but no session cookie, still make no request.
    if (account.syncEnabled) {
      const session = await readSessionOnce();

      if (session.checked) {
        if (isStopped()) {
          return;
        }
        account.email = session.email;
        emit();
        if (account.email !== null) {
          await sync.queueAll();
          await sync.sync();
        }
      }
    }
  }

  // Unmounting only stops callbacks from reaching the view. Sync keeps running
  // until the user signs out or turns it off explicitly.
  function stop(): void {
    if (isStopped()) {
      return;
    }
    lifecycle.stopped = true;
  }
  function dispose(): void {
    if (lifecycle.disposed) {
      return;
    }
    lifecycle.disposed = true;
    syncStore?.close();
    reviewStore?.close();
    engine.dispose();
    sorter.dispose();
  }
  async function setSync(next: boolean): Promise<void> {
    account.syncEnabled = next;
    deps.storage.setItem(SYNC_PREF_KEY, String(next));
    emit();
    if (!next) {
      await sync?.stop();
    } else if (account.email !== null) {
      await sync?.queueAll();
      await sync?.sync();
    }
    emit();
  }
  function updateLabels(next: string): void {
    if (next === labelsText) {
      deps.storage.setItem(LABELS_STORAGE_KEY, next);
      // CategoriesField repeats the value on `change`: that is the settings commit.
      const settings: SyncSettings = { labels: labels(), updatedAt: deps.now() };
      void sync?.updateSettings(settings);
      return;
    }
    labelsText = next;
    deps.storage.setItem(LABELS_STORAGE_KEY, next);
    emit();
  }
  async function deleteRun(run: SyncRun): Promise<void> {
    historyBusy = true;
    emit();

    try {
      await sync?.deleteRun(run);
    } finally {
      historyBusy = false;
      emit();
    }
  }
  async function loadDetails(run: SyncRun): Promise<void> {
    await sync?.loadDetails(run);
  }
  async function handleFiles(files: readonly File[]): Promise<void> {
    await sorter.classifyFiles(files, labels());
  }
  async function handleArchive(file: File): Promise<void> {
    recordError = null;
    emit();
    const runId = (currentRunId = deps.uuid());
    const hints = await loadHints(deps.openCategoryStore, labels());
    const run = await sorter.sortArchiveFile(file, labels(), runId, capture?.onReview, hints);
    if (run === null) {
      capture?.discard();
      reviewPending = 0;
      emit();
      return;
    }
    try {
      await sync?.recordRun(run);
      reviewPending = archiveBlob === null ? 0 : ((await capture?.commit(runId, archiveBlob)) ?? 0);
      emit();
    } catch (error) {
      capture?.discard();
      reviewPending = 0;
      recordError = `${file.name}: ${messageOf(error)}`;
      emit();
    }
  }

  return {
    start,
    prepareModel: () => sorter.prepareModel(),
    checkSession: auth.checkSession,
    stop,
    dispose,
    signIn: auth.signIn,
    signUp: auth.signUp,
    signOut: auth.signOut,
    deleteAccount: auth.deleteAccount,
    setSync,
    updateLabels,
    handleFiles,
    handleArchive,
    deleteRun,
    loadDetails,
    refreshInsights,
    ...createLibraryQueries((text) => engine.embedText(text)),
  };
}
