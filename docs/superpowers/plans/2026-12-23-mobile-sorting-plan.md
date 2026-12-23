# Mobile Sorting Experience Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pick a device-appropriate batch size, keep the screen awake while sorting, and show an estimated time remaining.

**Architecture:** A pure `chooseBatchSize` replaces the fixed constant; a small wake-lock helper is owned by the sorter controller; the ETA is derived from archive progress timestamps and rendered in the existing caption line.

**Tech Stack:** TypeScript, Svelte 5 runes, Bun tests, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-mobile-sorting-design.md`

## Global Constraints

- Model, device, dtype, prompts, thresholds and the ZIP contract stay unchanged.
- `VITE_BATCH_SIZE` always wins when valid; device hints only fill the gap; unknown → 8.
- Batch size stays within the existing 1–64 parser.
- Wake Lock is best effort and must never fail or delay a sort.
- ETA hides until a batch finished, never NaN/negative, disappears when sorting ends.
- No layout shift at 390px; English strings; semantic tokens; reduced motion intact.
- Guest flow: zero same-origin `/api` requests. No uploads.
- Git writes are blocked in opencode sessions: the human runs every commit step.

## Review Focus

- Devices without hints keep batch 8 and identical output.
- An invalid `VITE_BATCH_SIZE` falls back to the device value, not to a crash.
- Wake lock is released on success, failure, dispose and visibility loss, and re-requested on return.
- ETA is derived only from real progress and never divides by zero.
- Existing E2E and visual baselines pass; caption height is stable.

---

### Task 1: Device-aware batch size

**Files:** `src/lib/archive/batch-size.ts`, `batch-size.test.ts`

**Interfaces:** `chooseBatchSize(env: Record<string, string | undefined> | undefined, hints: { deviceMemory?: number; hardwareConcurrency?: number }): number`.

- [ ] **Step 1:** Failing tests: explicit valid `VITE_BATCH_SIZE` wins; invalid value falls back to hints; 4 GB / 8 cores → 4; 2 GB → 2; unknown → 8; always clamped to 1–64.
- [ ] **Step 2:** Run red, implement, green.
- [ ] **Step 3:** `BATCH_SIZE` in `sort.ts` uses `chooseBatchSize(buildEnv, navigatorHints())`, where hints read `navigator` defensively for non-browser runtimes.
- [ ] **Step 4:** `bun run test src/lib/archive/batch-size.test.ts`, typecheck, lint. Human commit.

### Task 2: Wake lock

**Files:** `src/lib/sorter/wake-lock.ts` (new), `wake-lock.test.ts`, `src/lib/sorter/controller.ts` + test

**Interfaces:** `keepAwake(target: WakeTarget = navigator): { release(): Promise<void> }` with
`WakeTarget = { wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> }; addEventListener?: ...; removeEventListener?: ...; visibilityState?: string }`.

- [ ] **Step 1:** Failing tests with a fake target: requests once, releases on release, re-requests after a visible event when active, swallows a rejected request, release after rejection is a no-op.
- [ ] **Step 2:** Implement; call it when an archive sort starts and release in `finally`.
- [ ] **Step 3:** Sorter tests assert keepAwake/release are called on success and failure via injected deps. Run tests, typecheck, lint. Human commit.

### Task 3: ETA

**Files:** `src/lib/sorter/controller.ts` + test, `src/lib/pages/AppPage.svelte`

**Interfaces:** `SorterSnapshot.etaSeconds: number | null`.

- [ ] **Step 1:** Failing test: given archive progress timestamps (inject `now`), `etaSeconds` is the rounded remaining seconds after at least one item; `null` when done is 0 or total is unknown; never negative.
- [ ] **Step 2:** Track `startedAt` when the archive sort begins and compute from `done/total`; clear when archive ends.
- [ ] **Step 3:** Render `about N min left` (or seconds under a minute) in the existing caption line. Check 390px has no shift.
- [ ] **Step 4:** `bun run test:e2e tests/e2e/visual.spec.ts`, full `bun run test:e2e`, `bun run validate`, `bun run quality`, `git diff --check`. Human commit.

### Task 4: Help text and final gate

**Files:** `src/lib/pages/HelpPage.svelte`

- [ ] **Step 1:** One sentence: large archives take longer on phones, the screen is kept awake while sorting, and the estimate appears after the first batch.
- [ ] **Step 2:** `bun run validate`, `bun run quality`, `bun run spell`, `git diff --check`. Human commit.
