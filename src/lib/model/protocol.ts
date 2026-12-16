export type Score = {
  label: string;
  score: number;
};

/** Local per-label class prototypes; never sent to the server. */
export type Prototypes = Record<string, number[]>;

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
  prototypes?: Prototypes;
};

export type ClassifyBatchRequest = {
  type: "classify-batch";
  id: string;
  images: Blob[];
  labels: string[];
  hints?: string[];
  prototypes?: Prototypes;
};

export type PrepareRequest = {
  type: "prepare";
  id: string;
};

export type QueryRequest = {
  type: "query";
  id: string;
  text: string;
};

export type BatchResult = {
  type: "batch-result";
  id: string;
  results: ClassifyResult[];
};

export type WorkerRequest = ClassifyRequest | ClassifyBatchRequest | PrepareRequest | QueryRequest;

export type ProgressMessage = { type: "progress"; progress: LoadProgress };

export type ClassifyResponse = { type: "result"; id: string } & ClassifyResult;

export type ReadyResponse = { type: "ready"; id: string };

export type QueryVectorResponse = {
  type: "query-vector";
  id: string;
  embedding: number[];
};

export type ErrorResponse = { type: "error"; id: string; message: string };

export type WorkerResponse =
  | ProgressMessage
  | ClassifyResponse
  | BatchResult
  | ReadyResponse
  | QueryVectorResponse
  | ErrorResponse;
