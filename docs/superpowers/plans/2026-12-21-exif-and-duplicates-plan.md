# EXIF Timeline and Duplicates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Capture EXIF metadata for indexed photos, group/filter the library by date and camera, and route exact and near-duplicates into a `duplicates/` folder in the sorted ZIP.

**Architecture:** `exifr` enriches `IndexedPhoto` in the existing best-effort indexer. A pure duplicate detector compares Int8 embeddings and content hashes, and `sortArchive` uses it to choose the output folder. `/library` gains date grouping, filters and a duplicates view over the local index.

**Tech Stack:** exifr 7.1.3, idb, Svelte 5, Tailwind v4 tokens, Bun tests, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-21-exif-and-duplicates-design.md`

## Global Constraints

- `exifr@7.1.3` exact; no other dependency changes. Import with `pick` for the wanted tags.
- EXIF parsing is best effort: GIF/BMP, missing tags or parse errors must never fail indexing.
- `duplicates/` keeps every file; nothing is deleted. Report rows use `category: duplicates`,
  status `sorted`, and an `error` naming the original.
- Near-duplicate threshold starts at cosine 0.97 and is measured on the sample dataset; the
  final value is recorded in README.
- No IndexedDB version bump for value fields; in-memory filtering for date/camera.
- Svelte 5 runes, English strings, semantic tokens, 44px targets, visible focus, reduced motion.
- Guest flow: zero same-origin `/api` requests. No photo leaves the device.
- Git writes are blocked in opencode sessions: the human runs every commit step.

## Review Focus

- Broken/missing EXIF never breaks indexing or sorting.
- Date grouping uses capture date, and undated photos are grouped explicitly.
- A near-duplicate of a review photo is not double-counted and keeps its review item.
- `duplicates/` naming is unique and the report stays consistent with counts.
- O(n²) comparison stays acceptable at 4000 photos.
- Library filters are a single pass and do not break semantic search.

---

### Task 1: EXIF capture

**Files:** `package.json`, `bun.lock`, `src/lib/library/types.ts`,
`src/lib/library/exif.ts` (new), `exif.test.ts`, `src/lib/library/indexer.ts`, indexer tests.

**Interfaces:** `readExifTags(image: Blob): Promise<{ takenAt?: number; camera?: string; gps?: { latitude: number; longitude: number }; width?: number; height?: number }>`; `IndexedPhoto` gains those optional fields.

- [ ] **Step 1:** Failing tests: a JPEG fixture with DateTimeOriginal/Make/Model yields `takenAt`, `camera`; a Blob without EXIF and a GIF yield `{}`; a throwing parser yields `{}`. Indexer test asserts the fields land on the record.
- [ ] **Step 2:** Run red. `bun add --exact exifr@7.1.3`; implement `readExifTags` with `exifr.parse(image, { pick: [...] })` and a try/catch; call it in the indexer flush alongside the thumbnail.
- [ ] **Step 3:** Green: targeted tests, `bun run typecheck`, `bun run lint`, `bun run test:coverage`.
- [ ] **Step 4:** Human commit with explicit paths.

### Task 2: Library timeline and filters

**Files:** `src/lib/pages/LibraryPage.svelte`, a small `src/lib/library/grouping.ts` (new) + test, E2E/visual as needed.

**Interfaces:** `groupByDay(records: readonly IndexedPhoto[]): { key: string; label: string; photos: IndexedPhoto[] }[]`; `filterLibrary(records, { year, camera, query })`.

- [ ] **Step 1:** Failing tests: groups sorted newest first, undated last, year/camera filters, empty result.
- [ ] **Step 2:** Implement pure helpers; add year and camera selects plus day headings to `/library`; keep semantic search working (filters apply to its results too).
- [ ] **Step 3:** `bun run test`, `bun run test:e2e tests/e2e/visual.spec.ts --update-snapshots`, full `bun run test:e2e`, `bun run validate`, `bun run quality`, `git diff --check`.
- [ ] **Step 4:** Human commit.

### Task 3: Duplicate detection core

**Files:** `src/lib/library/duplicates.ts` (new), `duplicates.test.ts`.

**Interfaces:** `findDuplicates(entries: readonly { id: string; archivedName: string; embedding: Int8Array; hash?: string }[], threshold?: number): Map<string, string>` mapping duplicate id → original id.

- [ ] **Step 1:** Failing tests: identical hashes group; cosine above/below threshold; earliest wins; empty/mismatched embeddings ignored; order-independent input gives the same groups.
- [ ] **Step 2:** Implement with Int8 dot products divided by 127² and normalized vectors; exact hash match short-circuits; keep O(n²) but skip zero vectors.
- [ ] **Step 3:** Measure on the sample dataset (200-image run) and record the chosen threshold.
- [ ] **Step 4:** Tests, typecheck, lint, coverage. Human commit.

### Task 4: Duplicates in the sorted ZIP

**Files:** `src/lib/archive/sort.ts`, `sort.test.ts`, `README.md`.

- [ ] **Step 1:** Failing tests: two near-identical images → second lands in `duplicates/`, report row has `category: duplicates`, status `sorted`, error naming the original; exact byte duplicates likewise; a distinct image stays in its category; counts add up.
- [ ] **Step 2:** Implement inside `sortArchive` using Task 3 with a per-run list; compute the content hash only when embeddings are close, to keep it cheap; name files with `uniquePath("duplicates/…")`.
- [ ] **Step 3:** Update README's ZIP contract; run `bun run test`, `bun run validate`, `bun run quality`, the archive E2E.
- [ ] **Step 4:** Human commit.

### Task 5: Library duplicates view and E2E

**Files:** `src/lib/pages/LibraryPage.svelte`, `tests/e2e/preset.spec.ts` or a library E2E, visual baselines.

- [ ] **Step 1:** Add a "Duplicates" toggle that clusters the local index with Task 3 and renders groups of thumbnails with counts; no delete action.
- [ ] **Step 2:** Regenerate baselines, run full `bun run test:e2e`, `bun run validate`, `bun run quality`, `git diff --check`.
- [ ] **Step 3:** Human commit.
