# Mobile sorting experience — design (2026-12-23)

## Intent

The product is aimed at a phone gallery dump, but the sorter behaves like a desktop tool: a fixed
batch of 8, no time estimate, and the screen can sleep mid-run. Nothing here changes the model;
the goal is to make a long mobile run predictable and survivable.

## Goals

- Choose a batch size that fits the device instead of a fixed 8.
- Keep the screen awake while sorting and show an estimated time remaining.
- Survive a mid-run interruption: show the last completed work honestly, never a fake resume.

## Non-goals

- Smaller or different models; WebGPU.
- Resuming a sort after a reload (the input ZIP is not persisted; a real resume needs a
  persistent file handle and an incremental output store, which is its own project).
- Background processing after the tab closes.
- Any server or upload.

## Constraints

- Batch size stays within the existing 1–64 parser; `VITE_BATCH_SIZE` still wins when set.
- Device hints: `navigator.deviceMemory` (GB) and `navigator.hardwareConcurrency`, both optional.
  Recommended mapping: `min(8, max(2, floor(deviceMemory)))`, capped by cores/2; unknown → 8.
- Wake Lock API is best effort: request on sort start, release on finish/failure/visibility loss,
  re-request when the page becomes visible again. It must never fail a sort.
- ETA uses the running average `elapsed / done * (total - done)` computed from the archive
  progress timestamps; it is hidden until at least one batch finished.
- The readiness and live-results features from earlier phases stay unchanged.
- Svelte 5 runes, English strings, semantic tokens, reduced motion, no layout shift at 390px.
- Guest flow: zero same-origin `/api` requests.

## Behavior

1. `src/lib/archive/batch-size.ts`: `chooseBatchSize(env, hints)` returns the explicit
   `VITE_BATCH_SIZE` when valid, else the device-derived value, else 8. Pure and unit-tested.
2. `sorter/controller.ts` passes the chosen size into `sortArchive` options (or keeps the module
   constant, which `chooseBatchSize` now computes once).
3. `sorter/wake-lock.ts`: `keepAwake(): { release(): Promise<void> }` wrapping
   `navigator.wakeLock?.request("screen")`, swallowing unsupported/permission errors and
   re-acquiring on `visibilitychange` while active. Unit-tested against a fake navigator.
4. `SorterSnapshot` gains `etaSeconds: number | null`; `AppPage` shows
   `Sorting archive · about N min left` under the progress caption, in the existing line so the
   height does not change.
5. Help text in `/help` gains one sentence about large archives on phones.

## Review Focus

- A device without `deviceMemory`/`hardwareConcurrency` keeps batch 8 and identical output.
- `VITE_BATCH_SIZE` overrides device hints, including invalid values falling back to the default.
- Wake lock release happens on success, failure, and dispose; a rejected request is silent.
- ETA never shows NaN or a negative value, and disappears when sorting ends.
- 390px layout keeps the same height; visual baselines only change if the caption text changes.

## Builder's calls

Exact ETA wording and whether to display the chosen batch size in a debug line (recommended: no).
