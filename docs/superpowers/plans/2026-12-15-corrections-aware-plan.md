# Corrections-Aware Classification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Use locally corrected photos as class prototypes during sorting, and keep the change only if accuracy improves on the existing labelled sample.

**Architecture:** Review decisions update the final category of an indexed photo; a pure helper averages those embeddings into per-category prototypes; the worker blends prototypes with text embeddings behind an optional protocol field. An offline accuracy run decides whether to keep it.

**Spec:** `docs/superpowers/specs/2026-12-14-corrections-aware-design.md`

## Global Constraints

- Blend exactly `normalize(0.7 * text + 0.3 * prototype)`; require at least 3 examples per label.
- Prototypes and corrections stay local; sync still sends only `string[]` labels.
- No model/device/dtype, ZIP, report or review-behavior changes.
- `worker.ts` remains the only module importing `@huggingface/transformers`; no second ONNX session.
- Prototype cache key must change when the prototype set changes.
- Keep the feature only if effective accuracy (`correct / 120`) improves by at least 2 percentage
  points over the 65.0% baseline; otherwise revert Task 3 and document the negative result.
- Svelte 5 runes, English strings, semantic tokens, no secrets. Git writes are blocked in opencode.

## Review Focus

- A label with 0–2 examples does not change predictions — Task 2.
- Renamed labels in correction history still map to the right prototype — Task 2.
- Wrong-kind worker messages do not delete unrelated pending requests — Task 3.
- Indexed categories reflect final review decisions, not the original guess — Task 1.
- Accuracy report is regenerated from the same 120 labelled sample; no gain → revert — Task 4.

---

### Task 1: Track final categories in the index

**Files:**
- Modify: `src/lib/library/store.ts`, `src/lib/review/controller.ts`, their tests
- `DB_VERSION` becomes 5: adding an index to an existing v4 database requires a version bump; all existing stores stay untouched.

**Interfaces:**
- Produces: `updateIndexedCategory(archivedName: string, category: string | null): Promise<void>`.

- [ ] **Step 1: Write the failing test**

In `store.test.ts`: put two indexed photos, update one by `archivedName`, assert only that record
changed. In `controller.test.ts`: after `setCategory(id, "food")` assert the indexed record for
that source carries `food`. Run red.

- [ ] **Step 2: Implement**

Bump to v5 and add a guarded `byArchivedName` index to `photoIndex` in `src/lib/db.ts` only.
Call `updateIndexedCategory` as best effort from the review controller
when a category is set. Do not block review on index failures.

- [ ] **Step 3: Gate**

`bun run format`, targeted tests, `bun run typecheck`, `bun run lint`, `bun run arch:check`.

- [ ] **Step 4: Commit**

Human runs the commit for this task with an explicit file list.

### Task 2: Prototype helper

**Files:**
- Create: `src/lib/categories/prototypes.ts`, `prototypes.test.ts`

**Interfaces:**
- `categoryPrototypes(records: readonly IndexedPhoto[], corrections: readonly Correction[], minExamples = 3): Record<string, number[]>`
- `blendLabelEmbedding(text: readonly number[], prototype: readonly number[] | undefined): number[]`

- [ ] **Step 1: Write failing tests**

Cover: fewer than 3 examples → no prototype; averaged/normalized vector; only sources present in
`corrections` contribute and `to` is the target label (so `store.rename`, which migrates correction
history, keeps prototypes correct); blend weights 0.7/0.3 and normalization; skip empty/mismatched
embeddings. Run red, then implement, then green.

- [ ] **Step 2: Gate and commit**

Targeted tests, typecheck, lint, coverage for the new module. Human commits with explicit paths.

### Task 3: Worker blending

**Files:**
- Modify: `src/lib/model/protocol.ts`, `worker.ts`, `engine.ts`, `engine.test.ts`,
  `src/lib/app/controller.ts` + tests; add helper files if max-lines requires.

**Interfaces:**
- Optional `prototypes?: Record<string, number[]>` on classify / classify-batch requests;
  `embedLabels(labels, hints, prototypes)` blends per label; cache key includes prototype labels.

- [ ] **Step 1: Write failing tests**

FakeWorker: prototypes are posted with classify; wrong-kind messages stay isolated. Unit test
`embedLabels` blending and cache invalidation when prototypes change. Run red.

- [ ] **Step 2: Implement**

Worker applies `blendLabelEmbedding` after text embeddings; app controller loads prototypes via
`allIndexedPhotos()` once per sort and passes them to engine calls. No second engine/session.

- [ ] **Step 3: Gate and commit**

Full unit suite, typecheck, lint, arch, validate. Human commits with explicit paths.

### Task 4: Accuracy decision

**Files:**
- Create/Update: `docs/quality/accuracy-report-2026-12-02.md` or a new dated report; script under
  `scripts/` if needed.

- [ ] **Step 1: Re-run the 120-photo sample with prototypes**

Seed prototypes from a documented training split of the labelled sample (at least 3 examples per
label), run classification on the remaining items, compute the same metrics as the existing
report. Do not use test labels to build prototypes.

- [ ] **Step 2: Compare and decide**

If effective accuracy improves, update the report and document the feature. If not, revert Task 3
code and record the negative result honestly. No commit until this decision is made.

- [ ] **Step 3: Final gate**

`bun run validate`, `bun run quality`, `bun run test:coverage`, `git diff --check`. Human commits the
final state with a message describing the measured outcome.
