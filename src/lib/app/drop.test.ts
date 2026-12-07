import { describe, expect, test } from "bun:test";

import { classifyDroppedFiles } from "./drop";

const file = (name: string, type = ""): File => new File(["bytes"], name, { type });

describe("classifyDroppedFiles", () => {
  test("detects archives by extension or MIME, case-insensitively", () => {
    const byName = file("holiday.zip");
    const byUpperCaseName = file("HOLIDAY.ZIP");
    const byMime = file("archive", "application/zip");

    expect(classifyDroppedFiles([byName])).toEqual({ archive: byName, images: [] });
    expect(classifyDroppedFiles([byUpperCaseName]).archive).toBe(byUpperCaseName);
    expect(classifyDroppedFiles([byMime]).archive).toBe(byMime);
  });

  test("detects images by MIME and by common extensions", () => {
    const byMime = file("photo", "image/jpeg");
    const byName = file("picture.png");
    const byUpperCaseName = file("holiday.JPG");
    const heic = file("scan.heic");

    expect(classifyDroppedFiles([byMime, byName, byUpperCaseName, heic])).toEqual({
      images: [byMime, byName, byUpperCaseName, heic],
    });
  });

  test("ignores unknown files", () => {
    expect(
      classifyDroppedFiles([
        file("notes.txt", "text/plain"),
        file("clip.mp4", "video/mp4"),
        file("payload", "application/octet-stream"),
      ]),
    ).toEqual({ images: [] });
  });

  test("keeps the input order of images", () => {
    const first = file("first.jpg", "image/jpeg");
    const second = file("second.png");
    const third = file("third.webp", "image/webp");

    expect(classifyDroppedFiles([third, first, second]).images).toEqual([third, first, second]);
  });

  test("returns only the archive for a mixed drop", () => {
    const photo = file("photo.jpg", "image/jpeg");
    const archive = file("holiday.zip", "application/zip");
    const picture = file("picture.png");
    const unknown = file("notes.txt", "text/plain");

    expect(classifyDroppedFiles([photo, archive, picture, unknown])).toEqual({
      archive,
      images: [photo, picture],
    });
  });

  test("returns an empty result for an empty drop", () => {
    expect(classifyDroppedFiles([])).toEqual({ images: [] });
  });
});
