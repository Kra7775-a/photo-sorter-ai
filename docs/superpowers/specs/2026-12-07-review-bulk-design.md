# Faster review decisions — design (2026-12-07)

## Intent

The review queue can assign a whole similarity cluster, but an archive with many unresolved items
still needs one decision at a time. Add a bounded bulk action, keyboard navigation and a visible
decision counter so a 100-item queue feels manageable.

## Goals

- One action accepts the model's suggestion for every unresolved item at or above 50% confidence.
- Arrow keys move between visible review rows; Enter/Space keep their native toggle behavior.
- Show `N of M decided` next to the page counter.

## Non-goals

- No auto-accept below 50%, no auto-save, no undo, no change to cluster grouping.
- No new categories, no changes to `report.csv`, rebuild or correction history.
- No global shortcuts while a select, input, textarea or dialog has focus.

## Constraints

- `ReviewController.setCategory(id, candidate)` on an unresolved item does **not** record a
  correction (`from === to`), so bulk accept must use exactly that path.
- Resolved items are never touched; `Skip` (null) stays a separate, explicit decision.
- Keep 44px touch targets, visible focus rings, `prefers-reduced-motion`, dark mode, Svelte 5 runes.
- English strings, semantic Tailwind tokens, 8px spacing.
- Guest/local-only behavior unchanged: no `/api` requests, no photos uploaded.

## Behavior

1. `src/lib/review/suggestions.ts` exports pure `suggestibleIds(items, threshold): string[]`:
   unresolved items (`category === null`) with finite `score >= threshold`, in current order.
2. In `ReviewPage.svelte`, a compact button appears above the queue when that list is non-empty:
   `Accept suggestions above 50% (N)`. Clicking opens the existing `Dialog` with title
   `Accept N suggestions?`, description explaining the 50% floor and that each decision can still
   be changed here. Confirm calls `setCategory(id, candidate)` for each id; Cancel does nothing.
3. Keyboard: a `<svelte:window onkeydown>` handler reacts only to ArrowLeft/ArrowRight/ArrowUp/
   ArrowDown, and only when the event target is not a select/input/textarea/button inside a dialog.
   It collects the visible `[data-review-row]` buttons in DOM order, finds the current one and
   focuses the next/previous (Up/Down move by the grid column count inferred from the focused
   element's offsetTop, with a simple fallback). Enter/Space remain native button actions.
4. The queue header shows `N of M decided` beside `Page X of Y`, where `N` counts items whose
   `category !== null`.

## Review Focus

- `suggestibleIds` must exclude resolved items, null/NaN scores and scores below the threshold.
- Bulk accept must not add corrections or insights — unit test with the real controller.
- Keyboard handler must not steal keys from selects or dialogs.
- E2E seeded queue: bulk accept changes only eligible items and the counter updates.
- Visual baselines for empty states stay unchanged; review page has no baseline today.

## Builder's calls

Exact DOM attribute for row buttons (`data-review-row` recommended) and whether Up/Down should
move by a fixed 4 columns (recommended: use offsetTop grouping rather than a hardcoded breakpoint).
