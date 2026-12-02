# Photo-archive category preset — design (2026-12-02)

## Intent

A 200-image sample from a generic photo collection sorted with the default labels produced
52/200 uncertain photos (26%). Replacing `documents`/`screenshots` with `architecture`/`art`
and adding English hints produced 39/200 (19.5%). The default labels must stay general-purpose,
so the measured set is exposed as an opt-in preset instead.

## Goals

- One action in `Categories` applies the preset's label list and hints.
- Everything stays local: no DB version bump, no server or sync changes.
- The action is explicit and confirmed; it never applies on load.

## Non-goals

- Changing `DEFAULT_LABELS`, the model, the worker or the ZIP contract.
- Several presets, auto-detection, or importing presets from a file.
- Sending hints or examples to the server.

## Constraints

- MobileCLIP's text tower is English-only, so labels and hints stay English.
- Opt-in sync still sends only a plain `string[]` of labels; hints and examples live in
  IndexedDB `photo-sorter-sync` v3.
- `CategoryManager.svelte` already owns the editable rows and a local `CategoryStore`;
  `app.updateLabels()` changes the label list used by sorting and sync settings.
- Confirmations in this UI use `Dialog.svelte` (see `ReviewPage.svelte` → Clear review data).

## Approaches considered

1. **One-click replace (chosen).** Rebuild the rows from the preset and overwrite hints for its
   labels. Predictable and reproduces the measured result; destructive, so a confirmation
   dialog is required.
2. **Merge into the current list.** Keep existing hints and add only missing labels. Less
   destructive, but `documents`/`screenshots` can remain and the measured result is not
   reproduced.
3. **Several presets in a dropdown.** Broader than the request and requires more UI decisions
   about naming, switching and comparison.

## Implementation

- Add `src/lib/categories/profiles.ts` exporting `PHOTO_ARCHIVE_PROFILE`: the seven English
  labels from the spike and a hint per label, aligned by index.
- In `CategoryManager.svelte`, add a `Use photo-archive preset` button next to `+ Add category`
  and a `Dialog` titled `Replace categories?` with a description that says labels and hints are
  replaced. Cancel leaves state untouched.
- On confirm: for every preset label, `store.put()` a profile with the preset hint while keeping
  any existing `exampleIds` and `updatedAt` for that label; then rebuild rows directly from the
  preset and call `app.updateLabels()` with the newline-separated labels. Do not use `applyText()`:
  it reuses the old row hints and would undo the preset hints.
- Profiles of removed labels stay in IndexedDB but are unused. No upgrade callback changes.
- Tests: a unit test for label/hint alignment, and an E2E case that applies the preset on `/app`
  and asserts the label list, hints and zero `/api` requests. `/app` gains a button, so visual
  baselines need a refresh.

## Builder's calls

Wording and exact placement of the button; preserving learned examples for labels that remain
is recommended (only the hint is overwritten).
