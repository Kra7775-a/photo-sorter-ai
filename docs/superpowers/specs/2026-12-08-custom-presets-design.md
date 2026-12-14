# Custom category presets — design (2026-12-08)

## Intent

The built-in photo-archive preset covers one kind of archive, but users who repeatedly sort the
same kind of photos (documents, products, wildlife) have to retype labels and hints every time.
Let them save the current category setup as a named local preset and switch back to it.

## Goals

- Save current labels + aligned hints under a name, locally.
- Apply a saved preset with one confirmation, preserving learned examples for labels that remain.
- Delete a saved preset with confirmation.
- Keep the built-in photo-archive preset as-is.

## Non-goals

- No server sync of presets; no sharing/import/export.
- No IndexedDB schema change: presets are local metadata, not review data.
- No renaming of built-in preset, no ordering UI beyond insertion order.
- No change to classification, ZIP, review or hints semantics.

## Constraints

- Labels already live in `localStorage` (`photo-sorter-labels`); hints live in IndexedDB category
  profiles. Saved presets need both, so store them as JSON in `localStorage` under
  `photo-sorter-presets`: `{ id, name, labels: string[], hints: string[] }[]`.
- Validate on load: ignore malformed entries, non-string names, empty label lists, misaligned
  hints (pad with empty strings); cap at 12 presets.
- Names are trimmed, non-empty, unique case-insensitively; duplicate name shows an inline error.
- Applying uses existing `profilesForPreset(set, existing, now)` and `app.updateLabels()` — same
  path as the built-in preset, so learned `exampleIds` survive.
- English UI strings, semantic tokens, 44px targets, visible focus, 8px spacing, Svelte 5 runes.
- Guest mode unchanged: zero `/api` requests.

## UI

- Header of `CategoryManager.svelte` keeps **Use photo-archive preset** and **+ Add category**; add
  **Save current as preset** (soft button) opening a Dialog with a name field and Save/Cancel.
- When presets exist, show a compact row below the header: `Saved presets:` then one chip per
  preset showing its name (Apply) and a small × (Delete). Apply and Delete each open a Dialog.
- No caption under chips; `aria-label` includes the preset name for both actions.

## Review Focus

- Malformed localStorage must not break startup.
- Applying a preset changes labels/hints but never deletes examples or corrections.
- Duplicate names and over-limit saves are rejected with a visible message.
- Delete affects only the saved preset, not category profiles.
- E2E: save → reload → apply to a changed label set → verify labels/hints and zero `/api`.

## Builder's calls

Exact chip layout (recommended: flex-wrap buttons with 44px coarse-pointer targets) and whether to
cap at 12 presets (recommended: yes).
