# Faster Review Decisions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a 50%-threshold bulk accept, keyboard navigation and a resolved counter to `/review`, without changing correction history or the ZIP contract.

**Architecture:** A pure helper selects eligible ids; the page drives the existing `ReviewController.setCategory` for each; a small keyboard helper moves focus between row buttons. No controller or store behavior changes.

**Tech Stack:** Svelte 5 runes, TypeScript, Bun tests, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-review-bulk-design.md`

## Global Constraints

- Threshold exactly `0.50`; only items with `category === null` and finite `score >= 0.50`.
- Use `ReviewController.setCategory(id, candidate)` so accepting a suggestion records no correction.
- Resolved items and `Skip` are never touched by the bulk action.
- No global keys while focus is in a select/input/textarea or inside a dialog.
- 44px touch targets, visible focus rings, reduced motion, dark mode, English strings, semantic
  tokens, 8px spacing.
- No `/api` requests, no photo uploads, no changes to rebuild/report/cluster logic.
- Git writes are blocked in opencode sessions: the human runs every commit step.

## Review Focus

- `suggestibleIds` excludes resolved, NaN and below-threshold scores — Task 1.
- Bulk accept adds zero corrections/insights — Task 1.
- Arrow keys do not steal input from selects/dialogs — Task 2.
- E2E seeded queue: only eligible items change and the counter updates — Task 2.
- Empty-state visuals stay unchanged — Task 2.

---

### Task 1: Eligibility helper and controller safeguard

**Files:**
- Create: `src/lib/review/suggestions.ts`, `src/lib/review/suggestions.test.ts`

**Interfaces:**
- Produces: `export const SUGGESTION_THRESHOLD = 0.5` and
  `export function suggestibleIds(items: readonly ReviewItem[], threshold = SUGGESTION_THRESHOLD): string[]`.

- [ ] **Step 1: Write the failing test**

Create `suggestions.test.ts` with items covering: unresolved above threshold, unresolved exactly at
threshold, unresolved below threshold, resolved with high score, unresolved with `NaN` score. Assert
only the first two ids are returned in current order.

- [ ] **Step 2: Run it to verify it fails**

Run: `bun run test src/lib/review/suggestions.test.ts`
Expected: FAIL — module does not exist.

- [ ] **Step 3: Implement the pure helper**

Filter `category === null`, `Number.isFinite(score)` and `score >= threshold`; map to ids. No imports
beyond `ReviewItem`. Add a short comment explaining why accepting a suggestion records no
correction.

- [ ] **Step 4: Verify with the real controller**

In the same test file, build a controller with injected stores, load two unresolved items (one
above, one below threshold), call `setCategory` for the eligible id with its candidate, and assert
`categories.corrections()` stays empty. Use the harness pattern from `controller.test.ts`.

- [ ] **Step 5: Run gate**

Run: `bun run format`, `bun run test src/lib/review/suggestions.test.ts`, `bun run typecheck`,
`bun run lint`. Expected: all green.

- [ ] **Step 6: Commit**

Human runs:
```bash
git add src/lib/review/suggestions.ts src/lib/review/suggestions.test.ts
git commit -m "feat: select review suggestions above a confidence threshold"
```

### Task 2: Review page UI and E2E

**Files:**
- Modify: `src/lib/pages/ReviewPage.svelte`, `src/lib/components/ReviewRow.svelte`,
  `tests/e2e/review.spec.ts`

**Interfaces:**
- Consumes: `suggestibleIds`, `SUGGESTION_THRESHOLD` from Task 1.
- Produces: `Accept suggestions above 50% (N)` button + dialog, arrow-key focus movement,
  `N of M decided` counter.

- [ ] **Step 1: Add the bulk action**

Compute eligible ids from `view.items`. When non-empty, show the button above the queue. Clicking
opens `Dialog` with the approved title/description; Confirm calls `setCategory(id, candidate)` for
each eligible item and closes; Cancel only closes. Set `saved = false`.

- [ ] **Step 2: Add keyboard navigation**

Tag each row's toggle button with `data-review-row`. Add a `<svelte:window onkeydown>` handler for
Arrow keys only; ignore events from select/input/textarea and from elements inside a dialog. Move
focus to the next/previous visible row button, grouping Up/Down by `offsetTop`.

- [ ] **Step 3: Add the decided counter**

In the queue header, show `{resolved.length} of {view.total} decided` beside the page counter.

- [ ] **Step 4: E2E**

Extend `tests/e2e/review.spec.ts` with a seeded queue containing one item at 0.7 and one at 0.3.
Assert the button shows `(1)`, clicking Confirm resolves only the 0.7 item, the counter reads
`1 of 2 decided`, and the correction store stays empty. Keep existing round-trip assertions.

- [ ] **Step 5: Full gate**

Run `bun run format`, `bun run test`, `bun run test:e2e tests/e2e/review.spec.ts`,
`bun run test:e2e`, `bun run validate`, `bun run quality`, `git diff --check`. Expected: all green.

- [ ] **Step 6: Commit**

Human runs:
```bash
git add -A
git commit -m "feat: bulk accept review suggestions and add keyboard navigation"
```
Check `git status -sb` first.
