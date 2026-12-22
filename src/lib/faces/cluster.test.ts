import { describe, expect, test } from "bun:test";

import { FACE_THRESHOLD, clusterFaces } from "./cluster";
import { clusterFacesRequest, type ClusterRequest, type ClusterResponse } from "./cluster.worker";
import type { FaceRecord } from "./store";
import type { FaceBox } from "./worker";

const face = (embedding: readonly number[]): FaceBox => ({
  box: { x: 0, y: 0, width: 10, height: 10 },
  score: 0.9,
  embedding: [...embedding],
});

const record = (photoId: string, ...embeddings: readonly (readonly number[])[]): FaceRecord => ({
  photoId,
  runId: "run-1",
  faces: embeddings.map((embedding) => face(embedding)),
  createdAt: 1,
});

describe("clusterFaces", () => {
  test("returns no clusters for no records or records without faces", () => {
    expect(clusterFaces([])).toEqual([]);
    expect(clusterFaces([record("no-faces")])).toEqual([]);
  });

  test("groups identical descriptors into one cluster", () => {
    expect(clusterFaces([record("a", [127, 0]), record("b", [127, 0])])).toEqual([
      { faces: [0, 1], photoIds: ["a", "b"] },
    ]);
  });

  test("compares directions after dividing Int8 descriptors by 127", () => {
    // Same direction, different magnitude: cosine is 1.
    expect(clusterFaces([record("strong", [127, 0]), record("weak", [64, 0])])).toEqual([
      { faces: [0, 1], photoIds: ["strong", "weak"] },
    ]);
  });

  test("keeps faces below the threshold in their own clusters", () => {
    // Orthogonal descriptors score exactly 0.
    expect(clusterFaces([record("a", [127, 0]), record("b", [0, 127])])).toEqual([
      { faces: [0], photoIds: ["a"] },
      { faces: [1], photoIds: ["b"] },
    ]);
  });

  test("defaults to the exported threshold", () => {
    // Cosine 1/sqrt(2) ~= 0.707 sits above the 0.6 default but below 0.8.
    const records = [record("a", [127, 0]), record("b", [90, 90])];

    expect(clusterFaces(records)).toEqual(clusterFaces(records, FACE_THRESHOLD));
    expect(clusterFaces(records, 0.8)).toHaveLength(2);
  });

  test("chains transitive similarities into one cluster", () => {
    // a~b and b~c score ~0.707; a and c are orthogonal.
    const records = [record("a", [127, 0]), record("b", [127, 127]), record("c", [0, 127])];

    expect(clusterFaces(records, 0.7)).toEqual([{ faces: [0, 1, 2], photoIds: ["a", "b", "c"] }]);
  });

  test("skips empty, zero and mismatched descriptors", () => {
    const records = [
      record("full-a", [127, 0]),
      record("empty", []),
      record("zero", [0, 0]),
      record("short", [127]),
      record("full-b", [127, 0]),
    ];

    // A permissive threshold proves the skips are not threshold effects.
    expect(clusterFaces(records, -1)).toEqual([{ faces: [0, 4], photoIds: ["full-a", "full-b"] }]);
  });

  test("lists each photo once per cluster", () => {
    // Two faces of one photo land in the same cluster.
    expect(clusterFaces([record("p", [127, 0], [127, 0]), record("q", [127, 0])])).toEqual([
      { faces: [0, 1, 2], photoIds: ["p", "q"] },
    ]);
  });

  test("is deterministic and order-stable across permutations", () => {
    const records = [
      record("a1", [127, 0]),
      record("b1", [0, 127]),
      record("a2", [127, 0]),
      record("b2", [0, 127]),
    ];

    expect(clusterFaces(records)).toEqual([
      { faces: [0, 2], photoIds: ["a1", "a2"] },
      { faces: [1, 3], photoIds: ["b1", "b2"] },
    ]);

    // The same memberships, with cluster and photo order following the input.
    expect(clusterFaces([...records].reverse())).toEqual([
      { faces: [0, 2], photoIds: ["b2", "b1"] },
      { faces: [1, 3], photoIds: ["a2", "a1"] },
    ]);
  });

  test("does not mutate the records", () => {
    const records = [record("b", [127, 0]), record("a", [127, 0])];

    clusterFaces(records);

    expect(records.map(({ photoId }) => photoId)).toEqual(["b", "a"]);
    expect(records[0]?.faces[0]?.embedding).toEqual([127, 0]);
  });
});

describe("clusterFacesRequest", () => {
  test("answers with clusters under the request id", () => {
    expect(
      clusterFacesRequest({
        requestId: 7,
        records: [record("a", [127, 0]), record("b", [127, 0])],
      }),
    ).toEqual({
      requestId: 7,
      clusters: [{ faces: [0, 1], photoIds: ["a", "b"] }],
    });
  });

  test("reports a failure under the request id", () => {
    // A corrupt stored record: the worker must answer instead of crashing.
    const broken = {
      requestId: 9,
      records: [{ photoId: "x", runId: "run-1", createdAt: 1, faces: [{ embedding: null }] }],
    } as unknown as ClusterRequest;

    const response = clusterFacesRequest(broken);

    expect(response.requestId).toBe(9);

    if (!("error" in response)) {
      throw new Error("Expected an error response");
    }

    expect(response.error).toEqual(expect.any(String));
  });
});

describe("cluster worker wiring", () => {
  test("posts the response on the worker scope", () => {
    const scope = self as unknown as {
      onmessage: ((event: MessageEvent<ClusterRequest>) => void) | null;
      postMessage: (message: ClusterResponse) => void;
    };
    const nativePostMessage = scope.postMessage;
    const sent: ClusterResponse[] = [];

    scope.postMessage = (message) => {
      sent.push(message);
    };

    try {
      scope.onmessage?.({
        data: { requestId: 3, records: [record("a", [127, 0])] },
      } as unknown as MessageEvent<ClusterRequest>);

      expect(sent).toEqual([{ requestId: 3, clusters: [{ faces: [0], photoIds: ["a"] }] }]);
    } finally {
      scope.postMessage = nativePostMessage;
    }
  });
});
