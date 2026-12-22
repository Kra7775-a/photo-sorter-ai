import { Human } from "@vladmandic/human";

/** One detected face: pixel box, detector confidence and the face descriptor. */
export type FaceBox = {
  box: { x: number; y: number; width: number; height: number };
  score: number;
  embedding: number[];
};

export type FaceRequest = {
  type: "detect";
  id: string;
  image: Blob;
};

export type FacesResponse = {
  type: "faces";
  id: string;
  faces: FaceBox[];
};

export type FaceErrorResponse = {
  type: "error";
  id: string;
  message: string;
};

export type FaceResponse = FacesResponse | FaceErrorResponse;

/**
 * Face-only configuration: the detector finds boxes, the mesh refines them and
 * the description model produces the embedding used for grouping. Every other
 * Human pipeline is disabled so only the face models are downloaded.
 */
const human = new Human({
  modelBasePath: "/models/human",
  cacheModels: true,
  debug: false,
  face: {
    enabled: true,
    detector: { enabled: true },
    mesh: { enabled: true },
    description: { enabled: true },
    iris: { enabled: false },
    emotion: { enabled: false },
    antispoof: { enabled: false },
    liveness: { enabled: false },
  },
  body: { enabled: false },
  hand: { enabled: false },
  object: { enabled: false },
  gesture: { enabled: false },
  segmentation: { enabled: false },
});

async function detect(image: Blob): Promise<FaceBox[]> {
  const bitmap = await createImageBitmap(image);

  try {
    const { face } = await human.detect(bitmap);

    return face.map((entry) => ({
      box: {
        x: entry.box[0],
        y: entry.box[1],
        width: entry.box[2],
        height: entry.box[3],
      },
      score: entry.score,
      embedding: entry.embedding ?? [],
    }));
  } finally {
    bitmap.close();
  }
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<FaceRequest>) => void) | null;
  postMessage: (message: FaceResponse) => void;
};

async function handle(request: FaceRequest): Promise<void> {
  try {
    scope.postMessage({ type: "faces", id: request.id, faces: await detect(request.image) });
  } catch (error) {
    scope.postMessage({ type: "error", id: request.id, message: toMessage(error) });
  }
}

// tfjs sessions are not reentrant, so requests are handled one at a time.
let queue: Promise<void> = Promise.resolve();

scope.onmessage = (event) => {
  queue = queue.then(() => handle(event.data));
};
