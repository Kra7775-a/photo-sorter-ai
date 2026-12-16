import { describe, expect, test } from "bun:test";

import type { ReportRow } from "../archive/naming";
import { BATCH_SIZE } from "../archive/sort";
import type { IndexedPhoto } from "../library/types";
import type { SyncStore } from "../sync/store";
import { CLOCK, deferred, EMAIL, harness, RUN } from "./controller.test-helpers";
import { DEFAULT_LABELS } from "./types";

const resultStub = {
  blob: new Blob(["zip"]),
  fileName: "sorted.zip",
  report: [],
  counts: { sorted: 1, skipped: 0, errors: 0 },
};

function reportRow(status: ReportRow["status"], archivedName: string): ReportRow {
  return {
    source: "album/a.jpg",
    archivedName,
    category: status === "review" ? "review" : "people",
    score: 0.8,
    margin: null,
    candidate: "people",
    runnerUp: null,
    status,
    error: "",
  };
}

describe("createAppController", () => {
  test("prepareModel delegates to the engine and marks the model ready", async () => {
    const h = harness();

    await h.app.prepareModel();

    expect(h.prepare).toHaveBeenCalledTimes(1);
    expect(h.last().sorter.modelReady).toBe(true);
    expect(h.last().sorter.preparingModel).toBe(false);
  });

  test("makes no auth or API calls while sync is off and no cookie exists", async () => {
    const h = harness();

    await h.app.start();

    expect(h.sync.load).toHaveBeenCalledTimes(1);
    expect(h.getSession).not.toHaveBeenCalled();
    expect(h.apiCalls()).toBe(0);
    expect(h.last().account.syncEnabled).toBe(false);
  });

  test("a stored on flag without a session cookie still makes no requests", async () => {
    const h = harness({ storedPref: true });

    await h.app.start();

    expect(h.last().account.syncEnabled).toBe(true);
    expect(h.getSession).not.toHaveBeenCalled();
    expect(h.apiCalls()).toBe(0);
    expect(h.sync.queueAll).not.toHaveBeenCalled();
    expect(h.sync.sync).not.toHaveBeenCalled();
  });

  test("checkSession with a session cookie loads the email", async () => {
    const h = harness({ cookie: "photo-sorter-session=1" });

    await h.app.checkSession();

    expect(h.getSession).toHaveBeenCalledTimes(1);
    expect(h.last().account.email).toBe(EMAIL);
  });

  test("checkSession without a cookie makes no auth call", async () => {
    const h = harness();

    await h.app.start();
    await h.app.checkSession();

    expect(h.getSession).not.toHaveBeenCalled();
    expect(h.last().account.email).toBeNull();
  });

  test("successful signIn replaces a stale guest session lookup", async () => {
    const h = harness();
    await h.app.checkSession();
    h.setCookie("photo-sorter-session=1");
    await h.app.signIn(EMAIL, "secret");
    await h.app.checkSession();
    expect(h.getSession).toHaveBeenCalledTimes(1);
    expect(h.last().account.email).toBe(EMAIL);
  });
  test("an HttpOnly session token without the hint makes no auth call", async () => {
    const h = harness({ cookie: "better-auth.session_token=abc" });

    await h.app.checkSession();

    expect(h.getSession).not.toHaveBeenCalled();
  });
  test("checkSession reuses the session read already done by start", async () => {
    const h = harness({ storedPref: true, cookie: "photo-sorter-session=1" });

    await h.app.start();
    await h.app.checkSession();

    expect(h.getSession).toHaveBeenCalledTimes(1);
    expect(h.last().account.email).toBe(EMAIL);
  });
  test("signIn with the preference already on queues and syncs", async () => {
    const h = harness({ storedPref: true });

    await h.app.start();
    await h.app.signIn(EMAIL, "secret");

    expect(h.signInEmail).toHaveBeenCalledWith({ email: EMAIL, password: "secret" });
    expect(h.last().account.email).toBe(EMAIL);
    expect(h.sync.queueAll).toHaveBeenCalledTimes(1);
    expect(h.sync.sync).toHaveBeenCalledTimes(1);
  });
  test("the repeated CategoriesField value commits deduplicated labels with a timestamp", async () => {
    const h = harness();
    const repeated = "people\n food \npeople\n\n";

    await h.app.start();
    h.app.updateLabels(repeated);
    expect(h.sync.updateSettings).not.toHaveBeenCalled();

    h.app.updateLabels(repeated);

    expect(h.sync.updateSettings).toHaveBeenCalledTimes(1);
    expect(h.sync.updateSettings).toHaveBeenCalledWith({
      labels: ["people", "food"],
      updatedAt: CLOCK,
    });
  });
  test("keeps stored labels across startup, edits and sync settings", async () => {
    for (const stored of ["people\n nature \npeople\n\n", "", "  \n \n\n"]) {
      const restored = harness({ storedLabels: stored });
      await restored.app.start();
      const expected = stored.trim() === "" ? DEFAULT_LABELS.join("\n") : "people\nnature";
      expect(restored.last().labelsText).toBe(expected);
    }
    const h = harness();
    await h.app.start();
    h.app.updateLabels("a\nb");
    expect(h.values.get("photo-sorter-labels")).toBe("a\nb");
    h.syncDeps()?.onSettings({ labels: ["x", "y"], updatedAt: 7 });
    expect(h.last().labelsText).toBe("x\ny");
    expect(h.values.get("photo-sorter-labels")).toBe("x\ny");
  });
  test("handleArchive records the sorter run and ignores a null run", async () => {
    const h = harness();
    const archive = new File(["zip"], "holiday.zip", { type: "application/zip" });

    await h.app.start();
    await h.app.handleArchive(archive);

    expect(typeof h.sortArchive.mock.calls[0][4]).toBe("function");
    expect(h.sync.recordRun).toHaveBeenCalledTimes(1);
    expect(h.sync.recordRun).toHaveBeenCalledWith({
      clientRunId: "run-1",
      sourceName: "sorted.zip",
      createdAt: CLOCK,
      counts: { sorted: 1, skipped: 0, errors: 0 },
      rows: [],
    });

    h.recordRun.mockClear();
    h.sortArchive.mockImplementation(async () => {
      throw new Error("corrupt zip");
    });

    await h.app.handleArchive(archive);

    expect(h.sync.recordRun).not.toHaveBeenCalled();
  });
  test("signOut clears the session and the preference and stops sync", async () => {
    const h = harness();

    await h.app.start();
    await h.app.signIn(EMAIL, "secret");
    await h.app.signOut();

    expect(h.values.get("photo-sorter-sync-enabled")).toBe("false");
    expect(h.last().account.email).toBeNull();
    expect(h.last().account.syncEnabled).toBe(false);
    expect(h.sync.stop).toHaveBeenCalledTimes(1);
  });
  test("stop is idempotent and does not stop sync", async () => {
    const h = harness();

    await h.app.start();
    h.app.stop();
    h.app.stop();

    expect(h.sync.stop).not.toHaveBeenCalled();
  });
  test("dispose closes the store once and is idempotent", async () => {
    const h = harness();

    await h.app.start();
    h.app.dispose();
    h.app.dispose();

    expect(h.closeStore).toHaveBeenCalledTimes(1);
    expect(h.engineDispose).toHaveBeenCalledTimes(1);
  });

  test("an unauthorized callback drops the session and the preference", async () => {
    const h = harness();

    await h.app.start();
    await h.app.signIn(EMAIL, "secret");
    h.syncDeps()?.onUnauthorized();

    expect(h.values.get("photo-sorter-sync-enabled")).toBe("false");
    expect(h.last().account.email).toBeNull();
    expect(h.last().account.syncEnabled).toBe(false);
    expect(h.last().account.error).toBe("Session expired. Please sign in again.");
    expect(h.sync.stop).toHaveBeenCalled();
  });

  test("a session cookie restores the email and queues local runs", async () => {
    const h = harness({ storedPref: true, cookie: "other=1; photo-sorter-session=1" });

    await h.app.start();

    expect(h.getSession).toHaveBeenCalledTimes(1);
    expect(h.last().account.email).toBe(EMAIL);
    expect(h.sync.queueAll).toHaveBeenCalledTimes(1);
    expect(h.sync.sync).toHaveBeenCalledTimes(1);
    expect(h.syncDeps()?.canSync()).toBe(true);
  });

  test("sync callbacks update runs, statuses, notices, settings and the canSync gate", async () => {
    const h = harness({ storedPref: true });

    await h.app.start();
    expect(h.syncDeps()?.canSync()).toBe(false);

    h.syncDeps()?.onSnapshot({
      runs: [RUN],
      statuses: { "run-1": "synced" },
      notice: "No connection",
    });
    h.syncDeps()?.onSettings({ labels: ["cats"], updatedAt: 7 });

    expect(h.last().runs).toEqual([RUN]);
    expect(h.last().runStatuses).toEqual({ "run-1": "synced" });
    expect(h.last().syncNotice).toBe("No connection");
    expect(h.last().labelsText).toBe("cats");

    await h.app.signIn(EMAIL, "secret");
    expect(h.syncDeps()?.canSync()).toBe(true);
  });

  test("stopping while openStore is pending prevents sync controller creation", async () => {
    const h = harness();
    const gate = deferred<SyncStore>();

    h.openStore.mockImplementation(() => gate.promise);
    const work = h.app.start();
    h.app.stop();
    gate.resolve(h.store);
    await work;

    expect(h.createSyncController).not.toHaveBeenCalled();
  });

  test("callbacks after stop are ignored", async () => {
    const h = harness();

    await h.app.start();
    h.app.stop();
    const emitted = h.last();

    h.syncDeps()?.onSnapshot({ runs: [RUN], statuses: {}, notice: "late" });
    h.syncDeps()?.onSettings({ labels: ["late"], updatedAt: 1 });

    expect(h.last()).toBe(emitted);
  });

  test("signIn reports auth errors and always clears busy", async () => {
    const h = harness();

    await h.app.start();
    h.signInEmail.mockImplementation(async () => ({ error: { message: "denied" } }));
    await h.app.signIn(EMAIL, "bad");

    expect(h.last().account.error).toBe("denied");
    expect(h.last().account.busy).toBe(false);
    expect(h.sync.queueAll).not.toHaveBeenCalled();

    h.signInEmail.mockImplementation(async () => {
      throw new Error("offline");
    });
    await h.app.signIn(EMAIL, "bad");

    expect(h.last().account.error).toBe("offline");
    expect(h.last().account.busy).toBe(false);
  });

  test("signUp uses the email prefix as name and starts sync when enabled", async () => {
    const h = harness({ storedPref: true });

    await h.app.start();
    await h.app.signUp(EMAIL, "secret");

    expect(h.signUpEmail).toHaveBeenCalledWith({
      email: EMAIL,
      password: "secret",
      name: "user",
    });
    expect(h.sync.queueAll).toHaveBeenCalledTimes(1);
    expect(h.sync.sync).toHaveBeenCalledTimes(1);

    h.signUpEmail.mockImplementation(async () => ({
      error: { message: undefined },
    }));
    await h.app.signUp(EMAIL, "secret");
    expect(h.last().account.error).toBe("Failed to create an account.");
  });

  test("signOut reports a failure but still clears the local session", async () => {
    const h = harness();

    await h.app.start();
    await h.app.signIn(EMAIL, "secret");
    h.signOut.mockImplementation(async () => {
      throw new Error("signout failed");
    });
    await h.app.signOut();

    expect(h.last().account.error).toBe("signout failed");
    expect(h.last().account.email).toBeNull();
    expect(h.last().account.syncEnabled).toBe(false);
    expect(h.sync.stop).toHaveBeenCalledTimes(1);
  });

  test("deleteAccount clears the session on success and reports server errors", async () => {
    const h = harness();

    await h.app.start();
    await h.app.signIn(EMAIL, "secret");
    await h.app.deleteAccount("secret");

    expect(h.deleteUser).toHaveBeenCalledWith({ password: "secret" });
    expect(h.last().account.email).toBeNull();
    expect(h.values.get("photo-sorter-sync-enabled")).toBe("false");
    expect(h.sync.stop).toHaveBeenCalledTimes(1);

    h.deleteUser.mockImplementation(async () => ({ error: { message: "wrong password" } }));
    await h.app.deleteAccount("wrong");
    expect(h.last().account.error).toBe("wrong password");
  });

  test("setSync stops sync when off and starts it for a signed-in user", async () => {
    const h = harness();

    await h.app.start();
    await h.app.signIn(EMAIL, "secret");
    await h.app.setSync(false);

    expect(h.values.get("photo-sorter-sync-enabled")).toBe("false");
    expect(h.last().account.syncEnabled).toBe(false);
    expect(h.sync.stop).toHaveBeenCalledTimes(1);

    await h.app.setSync(true);

    expect(h.values.get("photo-sorter-sync-enabled")).toBe("true");
    expect(h.last().account.syncEnabled).toBe(true);
    expect(h.sync.queueAll).toHaveBeenCalledTimes(1);
    expect(h.sync.sync).toHaveBeenCalledTimes(1);
  });

  test("setSync on without a session does not start sync", async () => {
    const h = harness();

    await h.app.start();
    await h.app.setSync(true);

    expect(h.sync.queueAll).not.toHaveBeenCalled();
    expect(h.sync.sync).not.toHaveBeenCalled();
  });

  test("handleFiles classifies through the engine with the current labels", async () => {
    const h = harness();
    const photo = new File(["bytes"], "a.jpg", { type: "image/jpeg" });

    await h.app.start();
    h.app.updateLabels("cats\n dogs ");
    await h.app.handleFiles([photo]);

    expect(h.classify).toHaveBeenCalledWith(photo, ["cats", "dogs"], undefined, {});
  });

  test("handleArchive loads prototypes once and passes them to classify and classifyBatch", async () => {
    const h = harness();
    const photos: IndexedPhoto[] = ["a", "b", "c"].map((id) => ({
      id,
      runId: "previous-run",
      source: `${id}.jpg`,
      archivedName: `review/${id}.jpg`,
      category: "people",
      status: "sorted",
      score: 0.5,
      embedding: Int8Array.from([127, 0]),
      createdAt: 1,
    }));

    h.allIndexedPhotos.mockImplementation(async () => photos);
    h.corrections.mockImplementation(async () =>
      photos.map((photo) => ({
        id: `correction-${photo.id}`,
        runId: "previous-run",
        source: photo.source,
        archivedName: photo.archivedName,
        from: "people",
        to: "food",
        at: 1,
      })),
    );

    await h.app.start();
    await h.app.handleArchive(new File(["zip"], "holiday.zip"));

    expect(h.allIndexedPhotos).toHaveBeenCalledTimes(1);

    const image = new Blob(["image"], { type: "image/jpeg" });
    const classify = h.sortArchive.mock.calls[0][2];
    const classifyBatch = h.sortArchive.mock.calls[0][4];

    if (classifyBatch === undefined) {
      throw new Error("sortArchive did not receive the batch classify callback");
    }

    await classify(image, ["food"], []);
    await classifyBatch([image], ["food"], []);

    expect(h.classify).toHaveBeenCalledWith(image, ["food"], [], { food: [1, 0] });
    expect(h.classifyBatch).toHaveBeenCalledWith([image], ["food"], [], { food: [1, 0] });
  });

  test("a failed index read does not block the sort", async () => {
    const h = harness();
    h.allIndexedPhotos.mockImplementation(async () => {
      throw new Error("index unavailable");
    });

    await h.app.start();
    await h.app.handleArchive(new File(["zip"], "holiday.zip"));

    expect(h.sortArchive).toHaveBeenCalledTimes(1);

    const classify = h.sortArchive.mock.calls[0][2];
    await classify(new Blob(["image"]), ["food"], []);

    expect(h.classify).toHaveBeenCalledWith(expect.any(Blob), ["food"], [], {});
  });

  test("deleteRun brackets the call with historyBusy and loadDetails delegates", async () => {
    const h = harness();
    const gate = deferred<void>();

    await h.app.start();
    h.deleteRun.mockImplementation(() => gate.promise);
    const work = h.app.deleteRun(RUN);

    expect(h.last().historyBusy).toBe(true);
    gate.resolve();
    await work;

    expect(h.last().historyBusy).toBe(false);
    expect(h.deleteRun).toHaveBeenCalledWith(RUN);

    await h.app.loadDetails(RUN);
    expect(h.loadDetails).toHaveBeenCalledWith(RUN);
  });

  test("handleArchive reports a failed recordRun with the file name", async () => {
    const h = harness();
    const archive = new File(["zip"], "holiday.zip", { type: "application/zip" });

    await h.app.start();
    h.recordRun.mockImplementation(async () => {
      throw new Error("storage full");
    });
    await h.app.handleArchive(archive);

    expect(h.last().recordError).toBe("holiday.zip: storage full");
  });

  test("indexes classified and review rows with quantized embeddings", async () => {
    const h = harness();

    await h.app.start();
    h.sortArchive.mockImplementation(async (_file, _labels, _classify, options) => {
      options?.onResult?.(reportRow("sorted", "people/a.jpg"), new Blob(["a"]), [0.25, -0.25]);
      options?.onResult?.(reportRow("review", "review/b.jpg"), new Blob(["b"]), [0.5, 0.5]);
      return resultStub;
    });

    await h.app.handleArchive(new File(["zip"], "holiday.zip"));

    expect(h.putIndexedPhotos).toHaveBeenCalledTimes(1);
    const records = h.putIndexedPhotos.mock.calls[0][0];
    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({
      id: "run-1:people/a.jpg",
      runId: "run-1",
      source: "album/a.jpg",
      archivedName: "people/a.jpg",
      category: "people",
      status: "sorted",
      score: 0.8,
      createdAt: CLOCK,
    });
    expect([...records[0].embedding]).toEqual([32, -32]);
    expect(records[1]).toMatchObject({
      id: "run-1:review/b.jpg",
      category: null,
      status: "review",
    });
  });

  test("skips errors, skipped rows and rows without embeddings", async () => {
    const h = harness();

    await h.app.start();
    h.sortArchive.mockImplementation(async (_file, _labels, _classify, options) => {
      options?.onResult?.(reportRow("error", ""));
      options?.onResult?.(reportRow("skipped", ""));
      options?.onResult?.(reportRow("sorted", "people/no-vector.jpg"), new Blob(["a"]));
      return resultStub;
    });

    await h.app.handleArchive(new File(["zip"], "holiday.zip"));

    expect(h.putIndexedPhotos).not.toHaveBeenCalled();
  });

  test("flushes records in bounded batches", async () => {
    const h = harness();

    await h.app.start();
    h.sortArchive.mockImplementation(async (_file, _labels, _classify, options) => {
      for (let index = 0; index < BATCH_SIZE + 2; index += 1) {
        options?.onResult?.(reportRow("sorted", `people/${index}.jpg`), new Blob(["a"]), [1, 0]);
      }
      return resultStub;
    });

    await h.app.handleArchive(new File(["zip"], "holiday.zip"));

    const sizes = h.putIndexedPhotos.mock.calls.map(([records]) => records.length);
    expect(sizes).toHaveLength(2);
    expect(sizes.reduce((total, size) => total + size, 0)).toBe(BATCH_SIZE + 2);
  });

  test("indexing failures do not fail the sort", async () => {
    const h = harness();

    await h.app.start();
    h.putIndexedPhotos.mockImplementation(async () => {
      throw new Error("database full");
    });
    h.sortArchive.mockImplementation(async (_file, _labels, _classify, options) => {
      options?.onResult?.(reportRow("sorted", "people/a.jpg"), new Blob(["a"]), [1, 0]);
      return resultStub;
    });

    await h.app.handleArchive(new File(["zip"], "holiday.zip"));

    expect(h.recordRun).toHaveBeenCalledTimes(1);
    expect(h.putIndexedPhotos).toHaveBeenCalledTimes(1);
  });
});
