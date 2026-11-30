# Review Workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users inspect uncertain ZIP classifications, assign categories locally, and download a rebuilt ZIP with corrections applied.

**Architecture:** `report.csv` gains `archived_name`; `sortArchive` reports review items through a callback, the app controller buffers them and bulk-persists with the sorted ZIP into IndexedDB v2. A new `src/lib/review/` slice owns the store, rebuild logic and controller; a `/review` route renders a paginated list with a detail panel.

**Tech Stack:** Bun tests, idb, Svelte 5 runes, zip.js + client-zip, Playwright, dependency-cruiser, Stryker.

**Spec:** `docs/superpowers/specs/2026-11-30-review-workflow-design.md`

## Global Constraints

- Bun only, exact dependency versions; no new dependency.
- Code/identifiers/comments English; UI strings English; semantic Tailwind tokens only.
- Photos never leave the device; `/review` is guest-accessible and makes no `/api` calls.
- `worker.ts` remains the only module importing `@huggingface/transformers`; no model re-run on rebuild.
- Keep every modified production file under 300 lines (`max-lines`).
- New `src/lib/**/*.ts` branches need tests.
- No commits without explicit approval.
- Final gates: `validate`, `quality`, `test:e2e`, `test:mutation:diff`, `matrix`.

## Review Focus

1. Rebuild must map `review/<name>` to the right report row — `archived_name` round-trip tests.
2. No orphaned review records on failed sort/sync — bulk-persist-after-success test.
3. IndexedDB v1→v2 migration must not lose runs/settings — store tests.
4. Corrected ZIP must preserve BOM/CRLF, dedup and unassigned review files — rebuild tests.
5. `/review` must work for guests and degrade gracefully without a stored archive — E2E.

---

### Task 1: CSV contract and review types

**Files:**
- Modify: `src/lib/archive/naming.ts`, `src/lib/archive/naming.test.ts`, `src/lib/archive/sort.ts`, `src/lib/archive/sort.test.ts`
- Create: `src/lib/review/types.ts`

**Interfaces:**
- Produces: `ReportRow.archivedName: string`; CSV header `source,archived_name,category,score,margin,candidate,runner_up,status,error`; `parseReportCsv(csv: string): ReportRow[]`; `ReviewDraft` and `ReviewItem` types; `SortArchiveOptions.onReview?: (item: ReviewDraft) => void`.

- [ ] **Step 1: Write failing tests**

`naming.test.ts`: header exact, BOM/CRLF preserved, a row with `archivedName: "review/photo (2).jpg"` round-trips through `buildReportCsv` → `parseReportCsv`, quoted commas/quotes are handled, legacy header without `archived_name` still parses with `archivedName: ""`.
`sort.test.ts`: a low-confidence file triggers `onReview` once with the exact yielded `name` before the entry is emitted; no callback still works.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test src/lib/archive/naming.test.ts src/lib/archive/sort.test.ts`
Expected: FAIL — missing column/parser/callback.

- [ ] **Step 3: Implement contract**

Add `archivedName` to `ReportRow`, header and CSV builder; add a small CSV parser that strips BOM, splits CRLF rows, unescapes quoted cells. In `sortArchive`, pass the computed `name` as `archivedName` to every report row and call `onReview` for review rows with the image Blob and decision metadata. Keep `sort.ts` under 300 lines.

- [ ] **Step 4: Verify**

Run: `bun test src/lib/archive/naming.test.ts`, `bun test src/lib/archive/sort.test.ts`, `bun run lint`, `bun run check`, `bun run typecheck`, `bun run arch:check`. Expected: PASS.

### Task 2: IndexedDB review store

**Files:**
- Create: `src/lib/review/store.ts`, `src/lib/review/store.test.ts`

**Interfaces:**
- Produces: `openReviewStore(): Promise<ReviewStore>` with `getPending(runId)`, `getLatestPendingRunId()`, `putRun(runId, items: ReviewItem[], archive: Blob)`, `setCategory(id, category: string | null)`, `clearRun(runId)`, `getArchive(runId)`, `close()`.

- [ ] **Step 1: Write failing tests**

fake-indexeddb: v1 database with runs/settings/outbox upgrades to v2 without data loss; bulk put/get items by run; latest pending run id; setCategory and clearRun; archive blob round-trip.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test src/lib/review/store.test.ts`
Expected: FAIL — module missing.

- [ ] **Step 3: Implement store**

Open the same `photo-sorter-sync` DB at version 2; add `reviewItems` (keyPath `id`, index `byRun`) and `reviewArchives` (keyed by `runId`). Keep existing stores untouched. Do not sync review data to the server.

- [ ] **Step 4: Verify**

Run: `bun test src/lib/review/store.test.ts`, `bun test src/lib/sync/store.test.ts`, `bun run lint`, `bun run typecheck`, `bun run arch:check`. Expected: PASS.

### Task 3: Wire sorting into the store

**Files:**
- Modify: `src/lib/sorter/controller.ts`, `src/lib/sorter/controller.test.ts`, `src/lib/app/controller.ts`, `src/lib/app/controller.test.ts`

**Interfaces:**
- Consumes: `ReviewDraft`, `openReviewStore` from Tasks 1–2.
- Produces: `SorterDeps.onReview?: (item: ReviewDraft) => void`; `sortArchiveFile(file, labels, runId?: string)`; app controller generates `runId` before sorting and bulk-persists after success.

- [ ] **Step 1: Write failing tests**

In sorter tests: `onReview` is forwarded to `sortArchive`; a supplied `runId` is used in the returned `SyncRun`. In app controller tests: a successful archive sort with review items calls the review store's `putRun` once with the generated `runId`, items and result blob; a failed sort or failed `recordRun` calls no `putRun`.

- [ ] **Step 2: Run tests to verify they fail**

Run the two test files; expect FAIL — wiring missing.

- [ ] **Step 3: Implement wiring**

App controller creates `runId = deps.uuid()` before `sorter.sortArchiveFile`, buffers `ReviewDraft`s in a local array via `onReview`, then after success builds `ReviewItem[]` and calls `reviewStore.putRun`. Sorter controller forwards `onReview` into `SortArchiveOptions` and accepts an optional `runId` for the `SyncRun`. Failure paths discard the buffer. Keep both controllers under 300 lines.

- [ ] **Step 4: Verify**

Run both test files plus `bun run check`, `bun run typecheck`, `bun run lint`, `bun run arch:check`. Expected: PASS.

### Task 4: Rebuild module

**Files:**
- Create: `src/lib/review/rebuild.ts`, `src/lib/review/rebuild.test.ts`

**Interfaces:**
- Produces: `reviewArchive(archive: Blob, items: readonly ReviewItem[]): Promise<Blob>`; returns a ZIP with corrected files moved out of `review/`, unassigned files left in place, and an updated `report.csv`.

- [ ] **Step 1: Write failing tests**

Build a fixture ZIP in the test with `client-zip`: one `review/pie mask.png`, one `nature/forest.jpg`, and a `report.csv` with `archived_name`. Assert after rebuild: corrected file is at `graphics/pie mask.png`, unassigned stays in `review/`, report header includes `archived_name`, corrected row has `status: "sorted"` and category `graphics`, BOM and CRLF intact.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test src/lib/review/rebuild.test.ts`
Expected: FAIL — module missing.

- [ ] **Step 3: Implement rebuild**

Read entries one at a time with lazy zip.js as in `sortArchive`; build a map from `archivedName` to assigned category; skip the old `report.csv`, update rows via `parseReportCsv`/`buildReportCsv`, and stream output with `client-zip`. No model calls.

- [ ] **Step 4: Verify**

Run: `bun test src/lib/review/rebuild.test.ts`, `bun run lint`, `bun run check`, `bun run typecheck`, `bun run arch:check`. Expected: PASS.

### Task 5: Review UI, route and docs

**Files:**
- Create: `src/lib/review/controller.ts`, `src/lib/pages/ReviewPage.svelte`, `src/routes/review/+page.svelte`
- Modify: `src/lib/components/AppHeader.svelte`, `src/lib/components/ArchiveResultCard.svelte`, `.dependency-cruiser.cjs`, `README.md`, `AGENTS.md`, `tests/e2e/review.spec.ts`

**Interfaces:**
- Consumes: review store and rebuild from Tasks 2–4.
- Produces: `createReviewController()` with `load()`, `setCategory(id, category)`, `saveOnly()`, `rebuild()`, `clear()`, `subscribe(listener)`.

- [ ] **Step 1: Implement controller and page**

Paginate 50 items, create/revoke object URLs per page, compact list with thumbnail/name/candidate/runner-up/category select plus a detail panel on row click. Primary button "Save & rebuild ZIP" downloads the rebuilt archive; secondary "Export report.csv" and "Save only"; "Clear review data" after success. Empty state when no pending run or no stored archive.

- [ ] **Step 2: Wire navigation and rules**

Add a `Review` link in `AppHeader` only when a pending run exists, and a direct link from `ArchiveResultCard` when review > 0. Add `src/lib/review/` to `pages-scope` and `routes-scope` allowlists without weakening other rules.

- [ ] **Step 3: E2E and docs**

New E2E: guest opens `/review`, sees the pending item from a seeded archive (fixture or UI-uploaded ZIP), assigns a category, downloads rebuilt ZIP and verifies its name. Document the workflow and new CSV column in README/AGENTS.

- [ ] **Step 4: Final gates**

Run `bun run format`, `bun run quality`, `bun run validate`, `bun run test:e2e`, `bun run test:coverage`, `bun run test:mutation:diff`, `bun run matrix`, `git diff --check`. Expected: green; mutation above 60. Show diff; do not commit.

## Self-Review Notes

- Spec coverage: CSV/types → Task 1; store → Task 2; wiring → Task 3; rebuild → Task 4; UI/docs → Task 5.
- All five Review Focus items have owning tests.
- No commits are built into the tasks.
- Legacy runs without `archived_name` are readable but not rebuildable, as documented.
