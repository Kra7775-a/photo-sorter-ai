import { describe, expect, test } from "bun:test";

import { emptyAppSnapshot } from "./types";

describe("emptyAppSnapshot", () => {
  test("is the initial view", () => {
    expect(emptyAppSnapshot()).toEqual({
      labelsText: "people\nfood\nanimals\nnature\ndocuments\nscreenshots\ntransport",
      sorter: {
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
    });
  });
});
