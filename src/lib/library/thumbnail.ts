/**
 * Best-effort square JPEG thumbnail. Decoding or canvas failures leave the
 * photo indexed without a thumbnail instead of failing the sort.
 */
export async function makeThumbnail(image: Blob, size = 128): Promise<Blob | undefined> {
  if (typeof document === "undefined" || typeof globalThis.createImageBitmap !== "function") {
    return undefined;
  }

  let bitmap: ImageBitmap | undefined;

  try {
    bitmap = await globalThis.createImageBitmap(image);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");

    if (context === null) {
      return undefined;
    }

    const side = Math.min(bitmap.width, bitmap.height);
    const left = (bitmap.width - side) / 2;
    const top = (bitmap.height - side) / 2;
    context.drawImage(bitmap, left, top, side, side, 0, 0, size, size);

    const jpeg = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.8),
    );

    return jpeg ?? undefined;
  } catch {
    return undefined;
  } finally {
    bitmap?.close();
  }
}
