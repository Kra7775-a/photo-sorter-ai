import { parse } from "exifr";

/** The few EXIF tags worth keeping for a local photo library. */
export type ExifTags = {
  takenAt?: number;
  camera?: string;
  gps?: { latitude: number; longitude: number };
  width?: number;
  height?: number;
};

const PICK = [
  "DateTimeOriginal",
  "CreateDate",
  "ModifyDate",
  "Make",
  "Model",
  "GPSLatitude",
  "GPSLongitude",
  "GPSLatitudeRef",
  "GPSLongitudeRef",
  "ImageWidth",
  "ImageHeight",
  "ExifImageWidth",
  "ExifImageHeight",
] as const;

type RawExif = {
  DateTimeOriginal?: Date | string;
  CreateDate?: Date | string;
  ModifyDate?: Date | string;
  Make?: string;
  Model?: string;
  GPSLatitude?: number | number[];
  GPSLongitude?: number | number[];
  GPSLatitudeRef?: string;
  GPSLongitudeRef?: string;
  ImageWidth?: number;
  ImageHeight?: number;
  ExifImageWidth?: number;
  ExifImageHeight?: number;
};

function toTime(value: Date | string | undefined): number | undefined {
  if (value === undefined) {
    return;
  }
  const time = value instanceof Date ? value.getTime() : Date.parse(value);

  return Number.isFinite(time) ? time : undefined;
}

/** Degrees/minutes/seconds arrays become a signed decimal degree. */
function toDegrees(
  value: number | number[] | undefined,
  ref: string | undefined,
): number | undefined {
  if (typeof value === "number") {
    return value;
  }
  if (value === undefined || value.length === 0) {
    return;
  }
  const [degrees, minutes = 0, seconds = 0] = value;
  const decimal = degrees + minutes / 60 + seconds / 3600;

  return ref === "S" || ref === "W" ? -decimal : decimal;
}

function toNumber(value: number | undefined): number | undefined {
  return Number.isFinite(value) ? value : undefined;
}

/**
 * Reads a few EXIF tags from an image Blob. Best effort: unsupported formats
 * (GIF, BMP), missing tags and parser errors all yield an empty object.
 */
export async function readExifTags(image: Blob): Promise<ExifTags> {
  let raw: RawExif | undefined;

  try {
    // exifr reads Blobs through FileReader, which the Bun test runtime lacks;
    // passing bytes keeps one code path for the browser and for tests.
    const bytes = new Uint8Array(await image.arrayBuffer());
    raw = (await parse(bytes, { pick: [...PICK] })) as RawExif | undefined;
  } catch {
    return {};
  }

  if (raw === undefined) {
    return {};
  }

  const takenAt = toTime(raw.DateTimeOriginal ?? raw.CreateDate ?? raw.ModifyDate);
  const camera = [raw.Make, raw.Model]
    .map((part) => part?.trim() ?? "")
    .filter(Boolean)
    .join(" ");
  const latitude = toDegrees(raw.GPSLatitude, raw.GPSLatitudeRef);
  const longitude = toDegrees(raw.GPSLongitude, raw.GPSLongitudeRef);
  const width = toNumber(raw.ExifImageWidth ?? raw.ImageWidth);
  const height = toNumber(raw.ExifImageHeight ?? raw.ImageHeight);

  return {
    ...(takenAt !== undefined ? { takenAt } : {}),
    ...(camera !== "" ? { camera } : {}),
    ...(latitude !== undefined && longitude !== undefined ? { gps: { latitude, longitude } } : {}),
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
  };
}
