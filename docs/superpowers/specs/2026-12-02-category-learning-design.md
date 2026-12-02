# Category manager and prompt hints from corrections

Date: 2026-12-02
Status: awaiting approval

## Intent

The user's ZIP benchmark still leaves ~41% of photos in review. Cluster grouping reduces the number of decisions but not the model's errors. Categories are currently a plain textarea with no examples or feedback: the system cannot learn why a user moved a photo from `buildings` to `graphics`. This change turns corrections into local prompt hints that participate in text embeddings, and adds a small category manager to edit them.

## Goals

- Store category profiles (label + hint + example ids) locally in IndexedDB.
- Record every review correction (`from` → `to`) locally.
- Use category hints in the worker's text embeddings without changing the English-only label or folder name.
- Show a compact "insights" card with the most frequent confusions and suggested hint edits.
- Keep opt-in sync of the plain label list working; never sync photos or examples.

## Non-goals

- No server-side learning, no cloud model, no telemetry.
- No automatic category assignment or silent prompt rewriting.
- No change to the ZIP contract or review rebuild path.
- No new dependency.

## Constraints

- Bun only, exact versions; Svelte 5 runes; semantic Tailwind tokens.
- `worker.ts` remains the only module importing `@huggingface/transformers`.
- Protocol changes stay consistent in `protocol.ts`, `engine.ts`, `worker.ts`, `sort.ts` and tests.
- New `src/lib/**/*.ts` branches need tests (Stryker).
- Production files stay under 300 lines.
- Old settings/categories without hints behave exactly as today.

## Decision

### Local data

- Bump the shared database to version 3 in both `src/lib/sync/store.ts` and `src/lib/review/store.ts`, adding:
  - `categories` (keyPath `label`): `CategoryProfile = { label: string; hint: string; exampleIds: string[]; updatedAt: number }`;
  - `corrections` (keyPath `id`, index `byRun`): `Correction = { id: string; runId: string; source: string; archivedName: string; from: string; to: string; at: number }`.
- `src/lib/categories/store.ts`: `openCategoryStore()` with `all()`, `put(profile)`, `rename(oldLabel, newLabel)`, `remove(label)`, `record(correction)`, `addExample(label, itemId)`, `corrections()`, `deleteCorrections(runId)`, `close()`. Local only.
- `src/lib/categories/insights.ts`: pure `summarizeCorrections(corrections)` → top confusions `{ from, to, count, suggestion }`. The suggestion always targets the `to` label, e.g. "food: photos suggested as people were moved here — add a hint describing what belongs here".
- `exampleIds` are derived automatically from corrected review items and hold `ReviewItem.id` values; category profiles do not copy image Blobs. The manager shows only their count.

### Prompt hints

- `labelPrompts(labels, hints?)` gains variable group counts: four base templates per label, plus one hint template `a photo of <label>, <hint>` when a non-empty hint exists. `averageLabelEmbeddings` accepts per-label counts.
- `WorkerRequest` gains `hints?: string[]` aligned with `labels`; `engine.classify(image, labels, hints?)` and `classifyBatch(images, labels, hints?)` forward it.
- `embedLabels(labels, hints)` uses the new prompt builder. Empty hints reproduce today's embeddings.
- `SortArchiveOptions` gains `hints?: string[]`; `sorter/controller.ts` forwards it; app controller supplies hints from category profiles for the active label set.

### UI and correction capture

- Replace the raw textarea with `src/lib/components/CategoryManager.svelte`: one row per category with editable label, hint input, example count and delete; "Add category"; a small "Advanced: edit labels as text" link preserving the old textarea. Label changes still call `app.updateLabels` so sync settings stay a plain `string[]`.
- `AppPage` shows a compact "Category insights" card from `summarizeCorrections` — top three confusions, no charts. It calls `app.refreshInsights()` in `onMount`, so navigating back from `/review` reloads fresh data without an event bus.
- `ReviewController.setCategory(id, category)` records a correction only when the old effective category (`item.category ?? item.candidate`) and the new category are both non-null and different. `null`/Skip is never recorded; resetting to `candidate` is recorded as old → candidate. Cluster assignment of an unresolved item yields exactly one correction. The item id is added to the `to` profile's `exampleIds`.
- Renaming a category in the manager migrates the profile key, rewrites `from`/`to` in existing corrections, and preserves `exampleIds`.
- `ReviewController.clear()` also calls `deleteCorrections(runId)` so the insights card does not keep pointing to deleted runs.
- Profile hints are keyed by label; removing a label keeps its history but excludes it from prompts.

### Sync

`SyncSettings.labels` stays unchanged. Hints, examples and corrections remain local, so no server validation changes.

## Verification

- Store tests: v2→v3 migration preserves runs/review items; category/correction round-trip; legacy rows still readable.
- `prompt.test.ts` and `engine.test.ts`: hints add one prompt per label; no hints → current behavior; protocol fields flow through engine and worker.
- `insights.test.ts`: pure summary ordering and suggestion text.
- E2E: set a hint in the manager, sort a small ZIP, confirm a review correction is recorded and the insights card updates; rebuild still downloads.
- `validate`, `quality`, `test:e2e`, `test:coverage`, `test:mutation:diff`, `matrix` green.

## Builder latitude

- Exact markup for category rows and insights card.
- Whether the advanced textarea is inline or collapsed; keep it available.
- Exact suggestion wording, as long as it stays English and plain.
