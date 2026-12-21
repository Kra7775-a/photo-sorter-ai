import { afterAll, describe, expect, test } from "bun:test";

import {
  findDuplicateGroups,
  type DuplicateRequest,
  type DuplicateRequestEntry,
  type DuplicateResponse,
} from "./duplicates.worker";

type WorkerScope = {
  onmessage: ((event: MessageEvent<DuplicateRequest>) => void) | null;
  postMessage: (message: DuplicateResponse) => void;
};

const scope = self as unknown as WorkerScope;
const nativePostMessage = scope.postMessage;

afterAll(() => {
  scope.postMessage = nativePostMessage;
});

const entry = (id: string, values: readonly number[]): DuplicateRequestEntry => ({
  id,
  archivedName: `nature/${id}.jpg`,
  embedding: Int8Array.from(values).buffer,
});

describe("findDuplicateGroups", () => {
  test("maps near-duplicate ids to the earliest original and echoes the request id", () => {
    const response = findDuplicateGroups({
      requestId: 7,
      entries: [entry("original", [127, 0]), entry("copy", [127, 0]), entry("other", [0, 127])],
    });

    expect(response.requestId).toBe(7);
    expect(response.groups).toEqual([["copy", "original"]]);
  });

  test("returns no groups for an empty request", () => {
    expect(findDuplicateGroups({ requestId: 1, entries: [] })).toEqual({
      requestId: 1,
      groups: [],
    });
  });

  test("reads each transferred buffer as Int8 without changing it", () => {
    const request: DuplicateRequest = {
      requestId: 2,
      entries: [entry("a", [127, -128, 0]), entry("b", [127, -128, 0])],
    };

    findDuplicateGroups(request);

    expect([...new Int8Array(request.entries[0].embedding)]).toEqual([127, -128, 0]);
    expect([...new Int8Array(request.entries[1].embedding)]).toEqual([127, -128, 0]);
  });
});

describe("worker message wiring", () => {
  test("replies on the worker scope with the mapped groups", () => {
    const sent: DuplicateResponse[] = [];
    scope.postMessage = (message) => {
      sent.push(message);
    };

    scope.onmessage?.({
      data: {
        requestId: 3,
        entries: [entry("a", [127, 0]), entry("b", [127, 0])],
      },
    } as MessageEvent<DuplicateRequest>);

    expect(sent).toEqual([{ requestId: 3, groups: [["b", "a"]] }]);
  });
});
