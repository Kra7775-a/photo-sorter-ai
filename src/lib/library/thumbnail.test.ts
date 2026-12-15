import { afterEach, describe, expect, mock, test } from "bun:test";

import { makeThumbnail } from "./thumbnail";

const globals = globalThis as Record<string, unknown>;
const nativeBitmap = globals.createImageBitmap;
const nativeDocument = globals.document;

afterEach(() => {
  for (const [key, value] of [
    ["createImageBitmap", nativeBitmap],
    ["document", nativeDocument],
  ] as const) {
    if (value === undefined) {
      Reflect.deleteProperty(globals, key);
    } else {
      globals[key] = value;
    }
  }
});

describe("makeThumbnail", () => {
  test("draws a center-cropped JPEG and releases the bitmap", async () => {
    const drawImage = mock((..._args: unknown[]) => undefined);
    const close = mock(() => undefined);
    const canvas = {
      width: 0,
      height: 0,
      getContext: (kind: string) => (kind === "2d" ? { drawImage } : null),
      toBlob: (callback: (blob: Blob | null) => void, type?: string) =>
        callback(new Blob(["jpeg"], { type })),
    };
    globals.document = {
      createElement: (tag: string) => (tag === "canvas" ? canvas : null),
    };
    globals.createImageBitmap = async () => ({ width: 200, height: 100, close });

    const result = await makeThumbnail(new Blob(["image"]), 64);

    expect(result?.type).toBe("image/jpeg");
    expect(await result?.text()).toBe("jpeg");
    expect([canvas.width, canvas.height]).toEqual([64, 64]);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 50, 0, 100, 100, 0, 0, 64, 64);
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("returns undefined when the image cannot be decoded", async () => {
    globals.document = { createElement: () => ({}) };
    globals.createImageBitmap = async () => {
      throw new Error("bad image");
    };

    expect(await makeThumbnail(new Blob(["bad"]))).toBeUndefined();
  });

  test("returns undefined when canvas is unavailable", async () => {
    expect(await makeThumbnail(new Blob(["bad"]))).toBeUndefined();
  });
});
