# Review workflow

Date: 2026-11-30
Status: accepted by delegation ("choose what you think is best")

## Intent

The benchmark showed 1626 of 3925 files (41.4%) landing in `review/` even after prompt ensembling. Today the user must open the downloaded ZIP and move files manually. The review workflow should let them inspect uncertain images, assign the right category, persist the decision locally, and download a corrected archive.

User chose persistent review items in IndexedDB. Browser clicks were ambiguous between three layouts and three export actions, so the layout and primary action are the builder's call (below).

## Goals

- Persistent review queue that survives reloads, stored locally in IndexedDB.
- Inspect uncertain images with their candidate, runner-up, score and margin.
- Assign a category per item, or explicitly skip it.
- Rebuild the output ZIP with assigned categories applied; keep `report.csv` consistent.
- Keep all photos local: no photo uploads, no cross-device sync of images.

## Non-goals

- No model training or automatic reclassification from corrections.
- No RAR/tar support and no changes to ZIP ingestion; the output `report.csv` gains one column as described below.
- No server-side storage of review items or photos.
- No new dependency.

## Constraints

- Bun only, exact dependency versions; `idb` already present.
- Svelte 5 runes, semantic Tailwind tokens, English UI.
- Main thread never imports `@huggingface/transformers`.
- New `src/lib/**/*.ts` branches need tests (Stryker mutates that tree).
- Memory: render only a page of thumbnails (50) and revoke object URLs on page change.
- `bun run validate`, `quality`, `test:e2e` stay green.

## Approaches considered

- **Session-only in-memory review** — rejected by the user; reload would lose work.
- **Grid of cards** — visually pleasant but heavy for 1626 items.
- **Compact list + detail panel (chosen)** — fast scanning with thumbnails, candidate labels and a click-to-expand preview for difficult cases.
- **Split view only** — good for single items, slow for a long queue.
- **Save labels only / export CSV only** — useful as secondary actions; the primary user outcome is a corrected archive.

## Decision

### Data

- Extend `src/lib/sync/store.ts` to DB version 2:
  - `reviewItems` store, keyPath `id`, index `byRun` on `runId`;
  - `reviewArchives` store, keyed by `runId`, storing the sorted ZIP `Blob`.
  - Existing runs/settings/outbox stores and APIs remain; only additive migration.
- `src/lib/review/types.ts`:
  - `ReviewItem = { id: string; runId: string; source: string; archivedName: string; candidate: string; runnerUp: string | null; score: number; margin: number | null; image: Blob; category: string | null; createdAt: number }`;
  - `ReviewSnapshot = { items: ReviewItem[]; total: number; busy: boolean; error: string | null; archiveReady: boolean }`.
- `archivedName` is the exact entry name inside the ZIP (after `safeFileName` and `uniquePath`). To make rebuild unambiguous, `ReportRow` gains `archivedName: string` and `report.csv` gains the `archived_name` column immediately after `source`. This is a ZIP-contract change: update README, naming tests and sort tests. Legacy runs without the column cannot be rebuilt; the review page hides rebuild for them.
- Sort pipeline: `SortArchiveOptions` gains `onReview?: (item: { source, archivedName, candidate, runnerUp, score, margin, image }) => void`. `sortArchive` calls it for each review row with the exact yielded `name`. `sorter/controller.ts` forwards it; the app controller generates `runId` **before** calling `sortArchiveFile` and buffers items in memory, then does one bulk `put` together with `result.blob` only after success. A failed sort or failed `recordRun` discards the buffer, so no orphaned review records appear.

### UI and flow

- New route `/review` with `AppHeader`; thin wrapper renders `src/lib/pages/ReviewPage.svelte`. The page is guest-accessible and makes no `/api` calls. It shows the most recent run that still has pending review items; an `AppHeader` link appears only when such a run exists, plus a direct link in `ArchiveResultCard`. If no `reviewArchives` blob exists for that run, show an explanatory empty state without the rebuild action.
- `src/lib/review/controller.ts` owns loading pages, assigning categories, saving and rebuilding. It is provided through `src/lib/app/context.ts` or a dedicated review context — builder's choice, but `/review` must not create a second AppController.
- The list shows thumbnail, original filename, candidate label with score, runner-up, and a category `<select>` plus "Skip". Clicking a row opens a detail panel with a larger preview and the exact score data. Pagination is 50 items per page.
- Primary action: **Save & rebuild ZIP** — persist corrections, rewrite the stored archive, and trigger a download. Secondary: **Export report.csv** and **Save only**.

### ZIP rebuild

- `src/lib/review/rebuild.ts`: pure-ish orchestration using the same lazy `ZipReader`/`BlobWriter` pattern as `sortArchive`.
  - Reads the stored sorted ZIP entry by entry.
  - For entries under `review/`, looks up a correction by `archivedName` (from the new CSV column / ReviewItem); assigned ones are written to `<category>/<safeFileName>` with fresh dedup, unassigned ones stay in `review/`.
  - Rebuilds `report.csv` with `status: "sorted"`, updated `category` and preserved `archived_name` for corrected rows; other rows unchanged. Uses existing `buildReportCsv`.
  - Writes output via `client-zip`, preserving BOM/CRLF and dedup.
- Rebuild never re-runs the model.

### Safety

- Storing the sorted ZIP doubles local storage for that run; offer a "Clear review data" action after a successful rebuild.
- Object URLs for thumbnails are created per page and revoked on page change/unmount.
- No review data is sent to the server.

## Verification

- Store tests with fake-indexeddb: migration v1→v2, bulk put/get review items by run, archive blob round-trip, clear.
- Naming/sort tests pin the new CSV header with `archived_name` and BOM/CRLF; existing consumers updated.
- `rebuild.test.ts` with a fixture ZIP: corrected file moves out of `review/`, unassigned stays, report.csv header/status/category updated and `archived_name` preserved.
- Component-level or E2E coverage of the review route: open `/review`, see items, assign a category, download rebuilt ZIP.
- After implementation: `bun run test:coverage`, `bun run test:mutation:diff`, `bun run matrix`.

## Builder latitude

- Exact context wiring for the review controller.
- Exact pagination control markup and detail-panel layout.
- Whether to store thumbnails or original Blobs; original Blobs are simpler and acceptable for a local-first app.
