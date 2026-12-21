import { findDuplicates } from "./duplicates";

/** One photo as sent to the worker: the embedding travels as a transferable buffer. */
export type DuplicateRequestEntry = {
  id: string;
  archivedName: string;
  embedding: ArrayBuffer;
};

export type DuplicateRequest = {
  requestId: number;
  entries: DuplicateRequestEntry[];
};

/** Duplicate id → original id pairs, ready for `clusterDuplicates`. */
export type DuplicateResponse = {
  requestId: number;
  groups: [string, string][];
};

/**
 * Rebuilds Int8 views over the transferred buffers and runs the detector.
 * Pure so the message mapping can be tested without a worker scope.
 */
export function findDuplicateGroups(request: DuplicateRequest): DuplicateResponse {
  const duplicates = findDuplicates(
    request.entries.map((entry) => ({
      id: entry.id,
      archivedName: entry.archivedName,
      embedding: new Int8Array(entry.embedding),
    })),
  );

  return { requestId: request.requestId, groups: [...duplicates] };
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<DuplicateRequest>) => void) | null;
  postMessage: (message: DuplicateResponse) => void;
};

scope.onmessage = (event) => {
  scope.postMessage(findDuplicateGroups(event.data));
};
