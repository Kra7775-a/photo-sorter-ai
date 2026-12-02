# Photo-archive Category Preset Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an opt-in button that replaces the category list and hints with the photo-archive set measured in the 2026-12-02 spike.

**Architecture:** A small data module owns the preset and the pure "apply to existing profiles" transformation. `CategoryManager.svelte` writes the resulting profiles to the local IndexedDB store, rebuilds its rows and calls the existing `app.updateLabels()`. No model, server, sync or schema changes.

**Tech Stack:** Svelte 5 runes, SvelteKit 3 SPA, Tailwind v4 semantic tokens, Bun tests, Playwright E2E.

**Spec:** `docs/superpowers/specs/2026-12-02-photo-archive-preset-design.md`

## Global Constraints

- English labels and hints only; MobileCLIP's text tower is English-only.
- IndexedDB `photo-sorter-sync` stays at version 3; no upgrade callback changes.
- Opt-in sync still sends only a plain `string[]` of labels, never hints or examples.
- `DEFAULT_LABELS` is not changed; the preset is opt-in and never applied automatically.
- Bun only; exact dependency versions; no `.env` or secret changes.
- Svelte 5 runes only; semantic Tailwind tokens, no raw colors or hex.
- Code, identifiers, comments and UI strings are English.
- Required gate: `bun run validate`; visual baselines update with `bun run test:e2e tests/e2e/visual.spec.ts --update-snapshots`.
- Git write commands are blocked in opencode sessions: the human runs the commit steps manually.

## Review Focus

- Cancel in the confirmation dialog leaves labels and hints untouched — E2E assertion in Task 2.
- A kept label's `exampleIds` and `updatedAt` survive the preset; only the hint is overwritten — unit assertion in Task 1.
- Profiles of removed labels stay in IndexedDB but are never returned by the apply transformation — unit assertion in Task 1.
- A guest applying the preset makes zero `/api` requests — E2E assertion in Task 2.
- The new button changes `/app` visuals — visual baseline refresh in Task 2.

---

### Task 1: Preset data and apply transformation

**Files:**
- Create: `src/lib/categories/profiles.ts`
- Test: `src/lib/categories/profiles.test.ts`

**Interfaces:**
- Consumes: `CategoryProfile` from `src/lib/categories/types.ts`.
- Produces:
  - `export type CategoryProfileSet = { labels: readonly string[]; hints: readonly string[] }`
  - `export const PHOTO_ARCHIVE_PROFILE: CategoryProfileSet` — labels exactly
    `["people", "food", "animals", "nature", "architecture", "art", "transport"]`; hints aligned
    by index: `"portraits of people, faces"`, `"plated meals and dishes"`,
    `"pets and wildlife, birds, insects"`, `"landscapes, mountains, forests, water, flowers"`,
    `"buildings, city streets, bridges, landmarks"`, `"sculptures, paintings, drawings, handmade objects"`,
    `"cars, trains, boats, bicycles"`.
  - `export function profilesForPreset(set: CategoryProfileSet, existing: readonly CategoryProfile[], now: number): CategoryProfile[]`

- [ ] **Step 1: Write the failing test**

Create `src/lib/categories/profiles.test.ts` with three tests:
1. `PHOTO_ARCHIVE_PROFILE.labels` equals the exact seven-label list and every hint is a
   non-empty English string with the same length as labels.
2. `profilesForPreset(PHOTO_ARCHIVE_PROFILE, existing, 99)` returns one profile per preset label,
   with preset hints, and for a kept label preserves `exampleIds` and `updatedAt` from `existing`
   (seed one `CategoryProfile` for `"nature"` with `exampleIds: ["i1"]`, `updatedAt: 7`).
3. A profile in `existing` whose label is not in the preset (for example `"documents"`) is absent
   from the result; a label with no existing profile gets `exampleIds: []` and `updatedAt: 99`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun run test src/lib/categories/profiles.test.ts`
Expected: FAIL — module `./profiles` does not exist.

- [ ] **Step 3: Implement `src/lib/categories/profiles.ts`**

Export the types and values from the Interfaces block. `profilesForPreset` maps over `set.labels`,
looks up `existing` by label and returns `{ label, hint: set.hints[index], exampleIds: existing?.exampleIds ?? [], updatedAt: existing?.updatedAt ?? now }`.
Use a plain indexed loop or `map` with a guard so `noUncheckedIndexedAccess` stays out of scope.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun run test src/lib/categories/profiles.test.ts`
Expected: PASS — 3 tests.

- [ ] **Step 5: Commit**

Human runs:
```bash
git add src/lib/categories/profiles.ts src/lib/categories/profiles.test.ts
git commit -m "feat: add photo-archive category preset data"
```

### Task 2: Confirmation UI and end-to-end behavior

**Files:**
- Modify: `src/lib/components/CategoryManager.svelte`
- Create test: `tests/e2e/preset.spec.ts`
- Modify: `tests/e2e/visual.spec.ts-snapshots/*.png` (regenerated baselines for `/app`)
- Modify: `README.md` (one short paragraph next to the Category manager section)

**Interfaces:**
- Consumes: `PHOTO_ARCHIVE_PROFILE`, `profilesForPreset` from Task 1; existing `store: CategoryStore`, `rows`, `applyText` semantics and `app.updateLabels()` from `CategoryManager.svelte`; `Dialog.svelte` with `title`/`description` snippets and `bind:open`.
- Produces: button `Use photo-archive preset` and dialog `Replace categories?` on `/app`.

- [ ] **Step 1: Write the failing E2E test**

Create `tests/e2e/preset.spec.ts` with one guest-flow test:
1. `page.goto("/app")`; record the initial value of the `Categories — one per line` textarea and
   watch `/api` requests plus console errors.
2. Click `Use photo-archive preset`; assert dialog `Replace categories?` is visible; click
   `Cancel`; assert the textarea still has the initial value.
3. Click `Use photo-archive preset` again; click `Confirm`; assert the textarea equals the seven
   preset labels joined by newlines.
4. Assert each `Hint for <label>` textbox equals the corresponding preset hint.
5. Assert zero `/api` requests and zero console errors.

Follow the watcher and timeout pattern in `tests/e2e/review.spec.ts`; no sign-in is needed.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun run test:e2e tests/e2e/preset.spec.ts`
Expected: FAIL — button `Use photo-archive preset` not found.

- [ ] **Step 3: Implement the UI**

In `CategoryManager.svelte`: add `let confirmPreset = $state(false)`. Add a `Button` labelled
`Use photo-archive preset` in the header next to `+ Add category`; wrap a `Dialog` with
`bind:open={confirmPreset}`, `size="sm"`, `title` snippet `Replace categories?` and `description`
snippet saying labels and hints are replaced while learned examples for remaining labels are kept.
`Cancel` closes without changes. `Confirm` calls an async handler that:
1. reads `await store.all()`;
2. computes `const next = profilesForPreset(PHOTO_ARCHIVE_PROFILE, profiles, Date.now())`;
3. writes every profile with `await store.put(profile)`;
4. rebuilds `rows` with a fresh `key` per label, `savedLabel: label`, `hint` from the preset and
   `examples` from the matching saved profile (reuse the existing `makeRow` shape);
5. calls `app.updateLabels(PHOTO_ARCHIVE_PROFILE.labels.join("\n"))`;
6. closes the dialog.

Set `error` through the existing `setError()` helper if a write fails. Do not call `applyText()`:
it reuses old row hints and would undo the preset hints.

- [ ] **Step 4: Run the E2E test to verify it passes**

Run: `bun run test:e2e tests/e2e/preset.spec.ts`
Expected: PASS — 1 test, no `/api` requests.

- [ ] **Step 5: Refresh visual baselines and documentation**

Run: `bun run test:e2e tests/e2e/visual.spec.ts --update-snapshots`
Expected: PASS with regenerated PNGs for `/app`.
Add one paragraph to `README.md` next to **Category manager, hints and insights**: the photo-archive
preset is opt-in, replaces labels and hints, keeps learned example counts, and stays local.

- [ ] **Step 6: Full gate**

Run: `bun run validate`, `bun run quality`, `git diff --check`
Expected: all exit 0; `validate` reports 0 failures.

- [ ] **Step 7: Commit**

Human runs:
```bash
git add -A
git commit -m "feat: add opt-in photo-archive category preset"
```
Check `git status -sb` first so unrelated files are not included.
