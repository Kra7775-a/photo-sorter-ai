import { isImagePath } from "../archive/naming";

export type DroppedFiles = {
  archive?: File;
  images: File[];
};

// HEIC/TIFF are accepted on drop so the existing skip logic can report them.
const EXTRA_IMAGE_EXTENSIONS = new Set(["heic", "heif", "tif", "tiff"]);

function isArchive(file: File): boolean {
  return file.name.toLowerCase().endsWith(".zip") || file.type.toLowerCase() === "application/zip";
}

function isImage(file: File): boolean {
  if (file.type.toLowerCase().startsWith("image/") || isImagePath(file.name)) {
    return true;
  }

  const dot = file.name.lastIndexOf(".");

  return dot > 0 && EXTRA_IMAGE_EXTENSIONS.has(file.name.slice(dot + 1).toLowerCase());
}

/**
 * Sorts a drop into the first archive and the images in their original order.
 * The caller processes only one of the two groups, never both.
 */
export function classifyDroppedFiles(files: readonly File[]): DroppedFiles {
  const result: DroppedFiles = { images: [] };

  for (const file of files) {
    if (isArchive(file)) {
      result.archive ??= file;
    } else if (isImage(file)) {
      result.images.push(file);
    }
  }

  return result;
}
