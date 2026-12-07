# Live Archive Results Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show classified counts and a bounded strip of recent thumbnails while an archive is still sorting, without changing the final ZIP or report contract.

**Architecture:** `sortArchive` emits each `ReportRow` through a new callback at the point it already updates progress. The sorter controller keeps a 12-row live window with local object URLs; a small component renders it during `archiveProgress` and disappears when the result card arrives.

**Tech Stack:** TypeScript, Svelte 5 runes, Tailwind v4 semantic tokens, Bun tests, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-04-progress-results-design.md`

## Global Constraints

- `ReportRow` from `src/lib/archive/naming.ts` remains the single source of truth.
- `onResult` fires exactly once per archive entry, including skipped/errors, in report order.
- Keep at most 12 live rows; revoke every dropped thumbnail URL, on new sort and on dispose.
- Review queue thumbnails must not be revoked by the live window.
- No model, batch, threshold, ZIP, sync or review behavior changes. No server calls.
- Svelte 5 runes, English strings, semantic tokens, 8px spacing, visible focus, reduced motion.
- Git writes are blocked in opencode sessions: the human runs every commit step.

## Review Focus

- Counts from live rows must sum to `archiveProgress.total` when sorting finishes — Task 1.
- A skipped or errored entry still emits a row (without image) — Task 1.
- Starting a second sort revokes the first run's URLs; dispose revokes all — Task 2.
- Live strip is hidden once `archiveResult` exists and does not shift layout on mobile — Task 2.
- Existing ZIP/report E2E assertions stay unchanged — Task 3.

---

### Task 1: Emit rows from sortArchive

**Files:**
- Modify: `src/lib/archive/sort.ts`, `src/lib/archive/sort.test.ts`

**Interfaces:**
- Produces: `SortArchiveOptions.onResult?: (row: ReportRow, image?: Blob) => void`.
- Consumes: existing `ReportRow`, `recordError`, `classifiedEntry`.

- [ ] **Step 1: Write the failing test**

In `sort.test.ts`, add an archive with one valid image, one non-image and one undecodable entry.
Assert `onResult` receives one row per entry, in order, with matching `status` values
(`sorted`/`review`, `skipped`, `error`), and that only the valid image row has a Blob argument.

- [ ] **Step 2: Run it to verify it fails**

Run: `bun run test src/lib/archive/sort.test.ts`
Expected: FAIL — `onResult` is never called.

- [ ] **Step 3: Implement the callback**

Add `onResult` to `SortArchiveOptions`. Call it immediately after `report.push` in
`classifiedEntry` (with `item.image`) and in `recordError` (no image). Do not touch `buildReportCsv`,
`downloadZip`, counting logic or progress ordering.

- [ ] **Step 4: Run the test and gate**

Run: `bun run test src/lib/archive/sort.test.ts`, `bun run typecheck`, `bun run lint`.
Expected: PASS, no type/lint errors.

- [ ] **Step 5: Commit**

Human runs:
```bash
git add src/lib/archive/sort.ts src/lib/archive/sort.test.ts
git commit -m "feat: emit archive report rows as they are produced"
```

### Task 2: Sorter state and UI

**Files:**
- Modify: `src/lib/sorter/controller.ts`, `src/lib/sorter/controller.test.ts`,
  `src/lib/pages/AppPage.svelte`
- Create: `src/lib/components/ArchiveLiveList.svelte`

**Interfaces:**
- Consumes: `onResult` from Task 1 and `deps.createUrl`/`deps.revokeUrl`.
- Produces: `SorterSnapshot.archiveRows: ArchiveRow[]` with `source`, `category`, `status`,
  optional `score`, optional `url`.

- [ ] **Step 1: Add the live window to the sorter**

On `sortArchiveFile`, reset/revoke previous rows, pass an `onResult` callback into
`deps.sortArchive`, push rows and keep only the last 12, revoking each dropped URL. Clear and revoke
on `archiveResult` and on `dispose`. Mark `modelReady` after a successful result as today.

- [ ] **Step 2: Unit-test the window**

Stub `deps.sortArchive` to emit 15 rows with distinct Blob images. Assert: final `archiveRows`
has 12 entries in order, the first 3 URLs were revoked, a second sort revokes the remaining 12,
dispose revokes all. Assert review rows from `onReview` use separate URLs that are not revoked here.

- [ ] **Step 3: Render the live strip**

Create `ArchiveLiveList.svelte`: a counts line (`X sorted · Y review · Z skipped · W errors`) and a
horizontal grid of up to 12 thumbnails, each with `alt` = source name and a small category label.
Use semantic tokens and `min-w-0`/`truncate` for long file names. In `AppPage.svelte`, render it only
while `archiveProgress` is present and `archiveRows.length > 0`; hide it with the result card.

- [ ] **Step 4: Run tests**

Run: `bun run test src/lib/sorter/controller.test.ts`, `bun run typecheck`, `bun run lint`.
Expected: PASS.

- [ ] **Step 5: Commit**

Human runs:
```bash
git add src/lib/sorter/controller.ts src/lib/sorter/controller.test.ts src/lib/pages/AppPage.svelte src/lib/components/ArchiveLiveList.svelte
git commit -m "feat: show live archive results during sorting"
```

### Task 3: Gate and E2E safeguard

**Files:**
- Modify: `tests/e2e/archive.spec.ts` only if a live-state assertion is added.

- [ ] **Step 1: Verify existing contract**

Run `bun run test:e2e tests/e2e/archive.spec.ts`; the existing assertions on `report.csv`,
counts and history must pass unchanged. If adding a live assertion, only check that a counts line
matching `/\d+ sorted/` is visible before the download link; do not depend on exact intermediate
numbers.

- [ ] **Step 2: Full gate**

Run `bun run test:e2e`, `bun run validate`, `bun run quality`, `bun run spell`, `git diff --check`.
Expected: all green; visual baselines unchanged because empty states are not affected.

- [ ] **Step 3: Commit (only if E2E was changed)**

Human runs:
```bash
git add tests/e2e/archive.spec.ts
git commit -m "test: assert live archive counts during sorting"
```
