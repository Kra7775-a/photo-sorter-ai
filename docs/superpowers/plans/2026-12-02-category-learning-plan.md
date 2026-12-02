# Category Learning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store category hints and review corrections locally, feed hints into label embeddings, and show simple correction insights on the sorter page.

**Architecture:** IndexedDB v3 adds `categories` and `corrections` stores alongside existing sync/review data. `prompt.ts` builds variable-length prompt groups per label; worker/engine/sort forward aligned `hints`. `ReviewController` records corrections; `AppController` refreshes a pure insights summary on each `/app` visit.

**Tech Stack:** Bun tests, idb, Transformers.js text tower, Svelte 5 runes, Playwright, Stryker.

**Spec:** `docs/superpowers/specs/2026-12-02-category-learning-design.md`

## Global Constraints

- Bun only, exact versions; no new dependency; no server or photo upload.
- Code/identifiers/comments English; UI strings English; semantic Tailwind tokens only.
- `worker.ts` remains the only module importing `@huggingface/transformers`.
- New `src/lib/**/*.ts` branches need tests (Stryker).
- Production files stay under 300 lines.
- `SyncSettings.labels` stays `string[]`; hints/examples/corrections are local only.
- No commits without explicit approval.
- Final gates: `validate`, `quality`, `test:e2e`, `test:coverage`, `test:mutation:diff`, `matrix`.

## Review Focus

1. DB v3 migration must preserve v2 runs/review items — Task 1 tests.
2. Hints must reach embeddings without changing no-hint behavior — Task 2 tests.
3. Corrections must record effective `from`, non-null transitions only, one per cluster assignment — Task 3 tests.
4. Insights must refresh when returning from `/review` — Task 3/4 E2E.
5. Rename/clear must migrate or delete associated data — Task 1 and 4 tests.

---

### Task 1: Local category and correction store

**Files:**
- Modify: `src/lib/sync/store.ts`, `src/lib/review/store.ts` (DB_VERSION 2 → 3, additive schema)
- Create: `src/lib/categories/types.ts`, `src/lib/categories/store.ts`, `src/lib/categories/store.test.ts`

**Interfaces:**
- Produces: `CategoryProfile = { label; hint; exampleIds: string[]; updatedAt }`; `Correction = { id; runId; source; archivedName; from; to; at }`;
  `openCategoryStore(): Promise<CategoryStore>` with `all()`, `put(profile)`, `rename(oldLabel, newLabel)`, `remove(label)`, `record(correction)`, `addExample(label, itemId)`, `corrections()`, `deleteCorrections(runId)`, `close()`.

- [ ] **Step 1: Write failing store tests**

fake-indexeddb: v2 data survives upgrade to v3; profile/correction round-trip; `rename` updates profile key and rewrites `from`/`to`; `addExample` is idempotent; `deleteCorrections(runId)` only removes that run; legacy DB without new stores upgrades cleanly.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test src/lib/categories/store.test.ts`
Expected: FAIL — module missing.

- [ ] **Step 3: Implement schema and store**

Bump both store files to version 3 with idempotent creation of `categories` (keyPath `label`) and `corrections` (keyPath `id`, index `byRun`). Implement CategoryStore locally, no server calls.

- [ ] **Step 4: Verify**

Run: category store test, `bun test src/lib/sync/store.test.ts`, `bun test src/lib/review/store.test.ts`, `bun run lint`, `bun run check`, `bun run typecheck`, `bun run arch:check`. Expected: PASS.

### Task 2: Prompt hints through the model stack

**Files:**
- Modify: `src/lib/model/prompt.ts`, `src/lib/model/prompt.test.ts`, `src/lib/model/protocol.ts`, `src/lib/model/worker.ts`, `src/lib/model/engine.ts`, `src/lib/model/engine.test.ts`, `src/lib/archive/sort.ts`, `src/lib/archive/sort.test.ts`, `src/lib/sorter/controller.ts`, `src/lib/app/controller.ts`, affected fixtures.

**Interfaces:**
- Produces: `labelPrompts(labels, hints?)` with variable per-label counts; `averageLabelEmbeddings(embeddings, counts?)`; `WorkerRequest.hints?: string[]`; `classify(image, labels, hints?)`, `classifyBatch(images, labels, hints?)`; `SortArchiveOptions.hints?: string[]`.

- [ ] **Step 1: Write failing tests**

`prompt.test.ts`: no hints → current 4 prompts per label; a hint adds exactly one hint template per label; grouping averages correctly with variable counts; empty hint ignored. `engine.test.ts`: hints are present on single/batch worker requests. `sort.test.ts`: `onReview` receives classification made with hints from options.

- [ ] **Step 2: Run tests to verify they fail**

Expected: FAIL — signatures missing.

- [ ] **Step 3: Implement**

Add hint template `a photo of <label>, <hint>` and variable-count grouping. Add `hints` to protocol/engine/worker; `embedLabels(labels, hints)` uses new prompt builder. Forward hints from app controller (from category profiles) → sorter controller → `SortArchiveOptions` → `classify`/`classifyBatch`. No hints preserves existing behavior exactly.

- [ ] **Step 4: Verify**

Run model/archive/sorter/app controller tests plus full `bun run test`, `bun run check`, `bun run typecheck`, `bun run lint`, `bun run arch:check`. Keep production files <300 lines. Expected: PASS.

### Task 3: Insights and correction capture

**Files:**
- Create: `src/lib/categories/insights.ts`, `src/lib/categories/insights.test.ts`
- Modify: `src/lib/review/controller.ts`, `src/lib/review/controller.test.ts` or `controller.review.test.ts`, `src/lib/app/types.ts`, `src/lib/app/controller.ts`, `src/lib/app/controller.review.test.ts`

**Interfaces:**
- Produces: `summarizeCorrections(corrections)` → top confusions `{ from, to, count, suggestion }` targeting the `to` label; `AppSnapshot.insights` and `AppController.refreshInsights()`.

- [ ] **Step 1: Write failing tests**

`insights.test.ts`: ordering by count, top-three slicing, suggestion names only `to`, ignores `from === to`. Controller tests: `setCategory` records a correction only for non-null effective transitions; `null`/same value → no record; reset to candidate records old → candidate; cluster assignment records one per item; `refreshInsights()` updates snapshot after a correction.

- [ ] **Step 2: Run tests to verify they fail**

Expected: FAIL — methods/types missing.

- [ ] **Step 3: Implement**

Add pure insights helper. ReviewController opens CategoryStore via injected adapter (or minimal local opener) and records corrections in `setCategory`; `addExample(to, item.id)` idempotently. AppController loads profiles/insights at `start()` and exposes `refreshInsights()`. Keep controllers <300 lines.

- [ ] **Step 4: Verify**

Run relevant tests plus full suite, `bun run check`, `bun run typecheck`, `bun run lint`, `bun run arch:check`. Expected: PASS.

### Task 4: Category manager UI and E2E

**Files:**
- Create: `src/lib/components/CategoryManager.svelte`
- Modify: `src/lib/pages/AppPage.svelte`, `src/lib/components/CategoriesField.svelte` (keep advanced textarea), `tests/e2e/review.spec.ts`, `README.md`, `AGENTS.md`, `.dependency-cruiser.cjs` if needed.

- [ ] **Step 1: Implement UI**

Replace the inline textarea with CategoryManager rows: editable label, hint input, example count, delete, add category, rename migration via store, and a collapsed advanced textarea that still calls `app.updateLabels`. Add a compact "Category insights" card (top three confusions) in AppPage, refreshed on mount. Guest-safe, no `/api`, semantic tokens, 44px targets, visible focus.

- [ ] **Step 2: E2E**

Set a hint in the manager, upload the existing small ZIP, confirm a review correction is recorded, return to `/app`, and assert the insights card updated and the hint persisted. Rebuild ZIP flow still passes. If seeding is needed, use the existing IndexedDB helper pattern from review.spec.ts; do not add binary fixtures.

- [ ] **Step 3: Docs and gates**

Document category profiles, hint semantics, local-only privacy and insights. Run `bun run format`, `bun run quality`, `bun run validate`, `bun run test:e2e`, `git diff --check`. Expected: green.

### Task 5: Coverage and mutation

- [ ] Run `bun run test:coverage`, `bun run test:mutation:diff`, `bun run matrix`; confirm score above 60 and matrix includes `categories/*` and updated `prompt.ts`. Show final diff. Do not commit.

## Self-Review Notes

- Spec coverage: store → Task 1; hints → Task 2; corrections/insights → Task 3; UI/E2E → Task 4; quality → Task 5.
- Review Focus items have owning tests.
- No commits built into tasks.
