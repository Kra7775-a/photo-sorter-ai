# Live archive results — design (2026-12-04)

## Intent

During archive sorting the UI shows only `done / total` and the current file name. For a 3925-photo
archive that is ~37 minutes with no visible evidence of progress beyond a counter. The goal is to
show what has already been classified while the final ZIP is still being built.

## Goals

- Emit each report row as soon as it is produced, including skipped and error entries.
- Show live counts and a small strip of recent classified thumbnails in `/app`.
- Keep the final ZIP, `report.csv` and history behavior exactly as they are.

## Non-goals

- No change to model, batch size, thresholds, ZIP contract or review queue.
- No partial ZIP download before the archive finishes.
- No server calls or uploads; thumbnails are local object URLs only.

## Constraints

- `sortArchive` streams entries one at a time; the new callback must not buffer the whole archive.
- `ReportRow` stays the single source of truth for status/category.
- Object URLs must be revoked when replaced, when a new sort starts and on dispose.
- Keep only a bounded number of thumbnails (recommended: 12) to avoid memory growth.
- Svelte 5 runes, semantic tokens, 8px spacing, English strings, accessible labels.
- Existing visual E2E baselines capture empty states, so they should not change.

## Approach

1. Extend `SortArchiveOptions` with `onResult?: (row: ReportRow, image?: Blob) => void`. Call it in
   `classifiedEntry` with the image, and in `recordError` without one. It fires once per archive
   entry, in the same place where `report.push` and `onProgress` already happen.
2. Extend `SorterSnapshot` with `archiveRows: ArchiveRow[]`, where an archive row carries `source`,
   `category`, `status`, optional `score`, and optional thumbnail `url`. Keep at most 12 rows;
   revoke the URL of any row dropped from the window.
3. In `sortArchiveFile`, pass `onResult` through to `deps.sortArchive`; clear and revoke previous
   rows when a new archive starts, and clear them when `archiveResult` is published or on dispose.
4. In `AppPage.svelte`, while `archiveProgress` is present, show a counts line
   (`X sorted · Y review · Z skipped · W errors`) and a horizontal grid of the recent thumbnails
   with their category label. Hide the strip once the final result card appears.
5. Keep `onReview` separate: uncertain images still go to the review queue exactly as before.

## Review Focus

- Skipped/error entries must be emitted too, so counts add up to `total`.
- A long archive must not accumulate object URLs — the 12-row window is the cap.
- Starting a second sort must revoke URLs from the first.
- Review items keep their own thumbnails; the live strip must not revoke those.
- Guest E2E still makes zero `/api` requests, and the ZIP/report contract assertions stay intact.

## Builder's calls

Exact thumbnail count (recommended: 12) and whether to keep the strip after completion
(recommended: no, the result card replaces it).
