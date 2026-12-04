export type Score = {
  label: string;
  score: number;
};

export type ClassifyResult = {
  ms: number;
  scores: Score[];
  embedding: number[];
};

export type LoadProgress = {
  loaded: number;
  total: number;
};

export type ClassifyRequest = {
  type: "classify";
  id: string;
  image: Blob;
  labels: string[];
  hints?: string[];
};

export type ClassifyBatchRequest = {
  type: "classify-batch";
  id: string;
  images: Blob[];
  labels: string[];
  hints?: string[];
};

export type PrepareRequest = {
  type: "prepare";
  id: string;
};

export type BatchResult = {
  type: "batch-result";
  id: string;
  results: ClassifyResult[];
};

export type WorkerRequest = ClassifyRequest | ClassifyBatchRequest | PrepareRequest;

export type ProgressMessage = { type: "progress"; progress: LoadProgress };

export type ClassifyResponse = { type: "result"; id: string } & ClassifyResult;

export type ReadyResponse = { type: "ready"; id: string };

export type ErrorResponse = { type: "error"; id: string; message: string };

export type WorkerResponse =
  | ProgressMessage
  | ClassifyResponse
  | BatchResult
  | ReadyResponse
  | ErrorResponse;
