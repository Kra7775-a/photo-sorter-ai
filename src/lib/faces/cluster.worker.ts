import { clusterFaces, type FaceCluster } from "./cluster";
import type { FaceRecord } from "./store";

/** One clustering request: every stored face record, in a stable order. */
export type ClusterRequest = {
  requestId: number;
  records: readonly FaceRecord[];
};

export type ClusterResponse =
  | { requestId: number; clusters: FaceCluster[] }
  | { requestId: number; error: string };

/**
 * Runs one request and always answers with its id: a failure is reported
 * against the request so the client never waits forever.
 */
export function clusterFacesRequest(request: ClusterRequest): ClusterResponse {
  try {
    return { requestId: request.requestId, clusters: clusterFaces(request.records) };
  } catch (error) {
    return {
      requestId: request.requestId,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<ClusterRequest>) => void) | null;
  postMessage: (message: ClusterResponse) => void;
};

scope.onmessage = (event) => {
  scope.postMessage(clusterFacesRequest(event.data));
};
