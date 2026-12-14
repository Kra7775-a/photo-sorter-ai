# Custom Presets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users save the current label/hint setup as a named local preset and apply or delete it later.

**Architecture:** A pure preset-storage module handles localStorage validation and naming rules; `CategoryManager.svelte` owns the dialogs/chips and reuses the existing `profilesForPreset` + `app.updateLabels()` path.

**Tech Stack:** TypeScript, Svelte 5 runes, Bun tests, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-custom-presets-design.md`

## Global Constraints

- Storage key `photo-sorter-presets`; value JSON array of
  `{ id, name, labels: string[], hints: string[] }`. Max 12 presets.
- Names trimmed, non-empty, unique case-insensitively; invalid input shows a visible error.
- On load: ignore malformed JSON/entries, empty labels, non-string names; pad/truncate hints to
  align with labels.
- Apply uses `profilesForPreset(set, existing, now)` and `app.updateLabels()` exactly like the
  built-in preset; learned `exampleIds` and corrections survive.
- Delete removes only the saved preset, never category profiles or corrections.
- English strings, semantic tokens, 44px coarse-pointer targets, visible focus, 8px spacing,
  Svelte 5 runes.
- Guest flow stays local: zero `/api` requests.
- Git writes are blocked in opencode sessions: the human runs every commit step.

## Review Focus

- Malformed localStorage must not break startup — Task 1.
- Duplicate/over-limit saves are rejected without mutating the list — Task 1.
- Applying a preset preserves examples/corrections — Task 2 unit + E2E.
- Delete is confirmed and affects only the preset — Task 2.
- Save → reload → apply → verify labels/hints with zero `/api` — Task 2.

---

### Task 1: Preset storage helpers

**Files:**
- Create: `src/lib/categories/presets.ts`, `src/lib/categories/presets.test.ts`

**Interfaces:**
- Produces:
  - `export type SavedPreset = { id: string; name: string; labels: string[]; hints: string[] }`
  - `export const PRESETS_STORAGE_KEY = "photo-sorter-presets"`
  - `loadPresets(storage: Pick<Storage, "getItem">): SavedPreset[]`
  - `writePresets(storage: Pick<Storage, "setItem">, presets: readonly SavedPreset[]): void`
  - `saveNamedPreset(presets: readonly SavedPreset[], name: string, labels: readonly string[], hints: readonly string[], id: string): { presets: SavedPreset[]; error?: string }`
  - `removePreset(presets: readonly SavedPreset[], id: string): SavedPreset[]`

- [ ] **Step 1: Write failing tests**

Cover: malformed JSON → `[]`; malformed entries/empty labels ignored; misaligned hints padded/truncated;
cap at 12; duplicate name case-insensitive returns error and unchanged list; empty name error; save
and delete return expected arrays. Run before implementation to see red.

- [ ] **Step 2: Implement helpers**

Validate defensively, preserve insertion order, trim labels/hints, cap on load and on save. Keep
helpers pure except the two storage wrappers. No new dependencies.

- [ ] **Step 3: Run gate**

Run `bun run format`, `bun run test src/lib/categories/presets.test.ts`, `bun run typecheck`,
`bun run lint`. Expected: green.

- [ ] **Step 4: Commit**

Human runs:
```bash
git add src/lib/categories/presets.ts src/lib/categories/presets.test.ts
git commit -m "feat: store custom category presets locally"
```

### Task 2: Category manager UI and E2E

**Files:**
- Modify: `src/lib/components/CategoryManager.svelte`, `tests/e2e/preset.spec.ts`
- Modify: `docs/superpowers/specs/2026-12-08-custom-presets-design.md` only for a builder ruling.

**Interfaces:**
- Consumes: Task 1 helpers and existing `PHOTO_ARCHIVE_PROFILE`, `profilesForPreset`,
  `app.updateLabels`, local `CategoryStore`.

- [ ] **Step 1: Load and display presets**

The app is a client-only SPA, so `CategoryManager.svelte` uses global `localStorage` directly via
`loadPresets(localStorage)` in `onMount`; no AppController method or context change is needed.
Keep the preset list in local `$state`. Render `Saved presets:` chips only when non-empty; each
chip has Apply and Delete with `aria-label` including the name.

- [ ] **Step 2: Save preset**

`Save current as preset` opens a Dialog with a name field; Save calls `saveNamedPreset` with
current rows (labels + hints), writes storage, updates local state, shows inline error on failure,
and closes only on success. Cancel is a no-op. `crypto.randomUUID()` supplies the id.

- [ ] **Step 3: Apply and delete**

Apply opens `Apply preset <name>?` Dialog; Confirm calls `profilesForPreset` with the saved set and
current profiles, writes them via `store.put`, rebuilds rows with saved hints, calls
`app.updateLabels(labels.join("\n"))`, closes. Delete opens `Delete preset <name>?`; Confirm removes
it from storage/state only.

- [ ] **Step 4: E2E**

Extend `tests/e2e/preset.spec.ts`: save a named preset from edited labels/hints, reload, change
labels, apply the saved preset, assert labels/hints restored and examples/corrections untouched,
delete it, and assert zero `/api` requests.

- [ ] **Step 5: Full gate**

Run `bun run format`, `bun run test`, `bun run test:e2e tests/e2e/preset.spec.ts`,
`bun run test:e2e`, `bun run validate`, `bun run quality`, `git diff --check`. Expected: all green.

- [ ] **Step 6: Commit**

Human runs:
```bash
git add -A
git commit -m "feat: save and reuse custom category presets"
```
Check `git status -sb` first.
