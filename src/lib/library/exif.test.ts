/// <reference lib="dom" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { readExifTags } from "./exif";

const photo = (path: string) =>
  new Blob([new Uint8Array(readFileSync(path))], { type: "image/jpeg" });

describe("readExifTags", () => {
  test("reads date, camera, GPS and size from an EXIF JPEG", async () => {
    const tags = await readExifTags(photo("tests/fixtures/exif-photo.jpg"));

    expect(tags.takenAt).toBe(Date.parse("2023-01-02T03:04:05"));
    expect(tags.camera).toBe("TestMake TestModel");
    expect(tags.gps?.latitude).toBeCloseTo(10.3417, 2);
    expect(tags.gps?.longitude).toBeCloseTo(40.8333, 2);
    expect(tags.width).toBe(64);
    expect(tags.height).toBe(48);
  });

  test("returns no tags for a JPEG without EXIF", async () => {
    expect(await readExifTags(photo("tests/fixtures/photo.jpg"))).toEqual({});
  });

  test("returns no tags for non-image bytes", async () => {
    expect(await readExifTags(new Blob(["not an image"]))).toEqual({});
  });

  test("returns no tags for a GIF", async () => {
    expect(
      await readExifTags(new Blob([new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])])),
    ).toEqual({});
  });
});
