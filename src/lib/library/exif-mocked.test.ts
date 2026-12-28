import { beforeEach, describe, expect, mock, spyOn, test } from "bun:test";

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

let parser: (bytes: Uint8Array, options: unknown) => Promise<RawExif | undefined>;

await mock.module("exifr", () => ({
  parse: (bytes: Uint8Array, options: unknown) => parser(bytes, options),
}));

const { readExifTags } = await import("./exif");

const image = () => new Blob(["fake-jpeg"]);

function setRaw(raw: RawExif | undefined): void {
  parser = async () => raw;
}

beforeEach(() => {
  setRaw(undefined);
});

describe("readExifTags with controlled EXIF tags", () => {
  test("reads CreateDate and ModifyDate when DateTimeOriginal is absent", async () => {
    setRaw({ CreateDate: "2023-01-02T03:04:05" });
    expect(await readExifTags(image())).toStrictEqual({
      takenAt: Date.parse("2023-01-02T03:04:05"),
    });

    setRaw({ ModifyDate: new Date("2024-05-06T07:08:09Z") });
    expect(await readExifTags(image())).toStrictEqual({
      takenAt: Date.parse("2024-05-06T07:08:09Z"),
    });
  });

  test("ignores invalid dates and does not call Date.parse without a date string", async () => {
    const dateParse = spyOn(Date, "parse");
    try {
      setRaw({});
      expect(await readExifTags(image())).toStrictEqual({});
      expect(dateParse).not.toHaveBeenCalled();

      setRaw({ DateTimeOriginal: "not-a-date", CreateDate: "2023-01-02T03:04:05" });
      expect(await readExifTags(image())).toStrictEqual({});
      expect(dateParse).toHaveBeenCalledTimes(1);

      const dateValue = new Date("2023-01-02T03:04:05Z");
      dateParse.mockClear();
      setRaw({ DateTimeOriginal: dateValue });
      expect(await readExifTags(image())).toStrictEqual({ takenAt: dateValue.getTime() });
      expect(dateParse).not.toHaveBeenCalled();
    } finally {
      dateParse.mockRestore();
    }
  });

  test("keeps numeric GPS coordinates verbatim regardless of hemisphere ref", async () => {
    setRaw({
      GPSLatitude: 10.5,
      GPSLatitudeRef: "S",
      GPSLongitude: -40.25,
      GPSLongitudeRef: "W",
    });
    expect(await readExifTags(image())).toStrictEqual({
      gps: { latitude: 10.5, longitude: -40.25 },
    });
  });

  test("converts DMS arrays with S/W/N/E refs and empty arrays are ignored", async () => {
    setRaw({
      GPSLatitude: [10, 30, 0],
      GPSLatitudeRef: "S",
      GPSLongitude: [40, 45, 0],
      GPSLongitudeRef: "W",
    });
    expect(await readExifTags(image())).toStrictEqual({
      gps: { latitude: -10.5, longitude: -40.75 },
    });

    setRaw({
      GPSLatitude: [10, 30],
      GPSLatitudeRef: "N",
      GPSLongitude: [40, 45],
      GPSLongitudeRef: "E",
    });
    expect(await readExifTags(image())).toStrictEqual({
      gps: { latitude: 10.5, longitude: 40.75 },
    });

    setRaw({ GPSLatitude: [10, 30], GPSLongitude: [40, 45] });
    expect(await readExifTags(image())).toStrictEqual({
      gps: { latitude: 10.5, longitude: 40.75 },
    });

    setRaw({ GPSLatitude: [], GPSLongitude: [40, 45] });
    expect(await readExifTags(image())).toStrictEqual({});
  });

  test("requires both latitude and longitude for a gps entry", async () => {
    setRaw({ GPSLatitude: [10, 30, 0] });
    expect(await readExifTags(image())).toStrictEqual({});

    setRaw({ GPSLongitude: [40, 45, 0] });
    expect(await readExifTags(image())).toStrictEqual({});
  });

  test("trims and joins Make and Model, omitting empty camera", async () => {
    setRaw({ Make: "  Canon  ", Model: " EOS R " });
    expect(await readExifTags(image())).toStrictEqual({ camera: "Canon EOS R" });

    setRaw({ Make: "   ", Model: " " });
    expect(await readExifTags(image())).toStrictEqual({});
  });

  test("returns an empty object when the parser throws", async () => {
    parser = async () => {
      throw new Error("corrupt EXIF");
    };
    expect(await readExifTags(image())).toStrictEqual({});
  });

  test("reads both ImageWidth/Height and ExifImageWidth/Height fallbacks", async () => {
    setRaw({ ImageWidth: 640, ImageHeight: 480 });
    expect(await readExifTags(image())).toStrictEqual({ width: 640, height: 480 });

    setRaw({ ExifImageWidth: 1024, ExifImageHeight: 768 });
    expect(await readExifTags(image())).toStrictEqual({ width: 1024, height: 768 });
  });
});
