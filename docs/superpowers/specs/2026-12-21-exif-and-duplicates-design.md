# EXIF timeline and duplicate detection — design (2026-12-21)

## Intent

A phone gallery is a dump of thousands of photos. Two cheap wins make it navigable: real capture
dates and duplicate grouping. Faces and mobile performance are deliberately later phases.

## Goals

- Capture capture date, camera, GPS and pixel size for every indexed photo (best effort).
- Group and filter photos by year, camera and date in `/library`.
- Detect exact duplicates (identical bytes) and near-duplicates (embedding similarity), both in the
  sorted archive and in the library.

## Non-goals

- Face detection/grouping, person naming.
- Batch processing on mobile, battery tuning, model changes.
- Server-side anything; no photo leaves the device.

## Constraints

- `exifr@7.1.3` (MIT) parses Blobs; import only what is needed, use `pick` for the wanted tags.
  Browser bundle supports JPEG/HEIC/TIFF/PNG; GIF/BMP have no EXIF and must degrade to undefined.
- `photoIndex` values gain optional fields; IndexedDB needs no version bump for value fields, but
  indexes by date would need one. Prefer in-memory filtering over a bump.
- Duplicates in the sorted ZIP keep every file: near-duplicates move to a `duplicates/` folder,
  nothing is deleted. `report.csv` stays the single source of truth.
- Near-duplicate threshold is a spike candidate, starting at cosine 0.97 on normalized embeddings.
- O(n²) comparison per run is acceptable: ~8M pairs for 4000 photos with Int8 dot products.
- Svelte 5 runes, English strings, semantic tokens, 44px targets, no layout shift.

## Behavior

### EXIF

1. `IndexedPhoto` gains optional `takenAt?: number` (ms), `camera?: string`, `gps?: { latitude,
   longitude }`, `width?: number`, `height?: number`.
2. `library/indexer.ts` parses the image Blob with
   `exifr.parse(image, { pick: ["DateTimeOriginal","CreateDate","Make","Model","GPSLatitude",
   "GPSLongitude","ExifImageWidth","ExifImageHeight"] })` inside the existing best-effort try;
   failures never fail a sort.
3. `/library`: a year select and a camera select filter results; when no query is typed, results are
   grouped by day with a date heading. Photos without `takenAt` sit under "Undated" at the end.

### Duplicates

1. Exact duplicates: SHA-256 of the image bytes; the second and later copies are reported.
2. Near-duplicates: cosine on normalized embeddings (Int8-quantized once per entry) at or above
   the threshold; the earliest entry is the original, later ones are duplicates.
3. Sorted ZIP: duplicates are written under `duplicates/` with the usual unique-name rules; the
   report row keeps the classified `candidate`/`score`, sets `category` to `duplicates`, status
   `sorted`, and fills `error` with `near-duplicate of <original archived name>` (or
   `exact duplicate of ...`). Counts stay consistent because the row is still `sorted`.
4. `/library`: a "Duplicates" toggle groups indexed photos into duplicate clusters with thumbnails
   and a count; no deletion action (the app never deletes the user's originals).

## Review Focus

- EXIF parse failure, GIF/BMP input and missing tags must not break indexing.
- Date grouping must use the photo's capture date, not the sort time; time zone drift across days is
  acceptable but must be documented.
- A near-duplicate of a photo already in `review/` must not be double-counted or lose its review item.
- Duplicate detection must not compare across different label sets in a misleading way (embeddings
  come from one model, so they are comparable; state this).
- The `duplicates/` folder changes the ZIP contract: README, tests and the report header usage must
  be updated together.
- Library filtering must stay fast with 10k records (single pass per filter).

## Builder's calls

Exact threshold after measuring on the sample dataset, the `duplicates/` naming, and whether the
library duplicates toggle lives next to the search box or in a separate tab.
