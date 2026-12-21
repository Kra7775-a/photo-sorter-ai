# Documents & Scans Preset Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a second built-in category preset for documents and scans and let users pick between built-in presets in one dialog.

**Architecture:** `profiles.ts` gains a second `CategoryProfileSet`. `CategoryManager.svelte` replaces the single preset button with a "Use preset…" dialog containing radio options; applying a preset keeps using the shared `writePresetSet`/`profilesForPreset` path. Evidence: on 200 certificate images every decodable variant classified as `document` (100% consistency), while a run without a documents class scattered them.

**Tech Stack:** Svelte 5 runes, Tailwind v4 tokens, Bun tests, Playwright.

## Global Constraints

- Photo-archive preset content and behavior stay unchanged.
- Documents preset labels exactly: `documents`, `screenshots`, `receipts`, `handwritten`, `photographs`
  with the hints `scanned paper, certificates, forms with printed text`;
  `computer screen captures with interface`; `receipts, invoices and tickets with numbers`;
  `handwritten notes and letters`; `camera photos of people, animals, objects and scenes`.
- Applying any preset preserves learned `exampleIds` and never deletes corrections.
- English strings, semantic tokens, 44px targets, visible focus, Svelte 5 runes.
- Guest flow: zero same-origin `/api` requests.
- Git writes blocked in opencode: the human commits.

## Review Focus

- Selecting the documents preset sets exactly the five labels and their hints.
- Cancel changes nothing; photo-archive flow still works.
- Learned examples survive applying either preset.
- Old E2E selectors referencing "Use photo-archive preset" are updated everywhere.
- Visual baselines regenerated deliberately.

### Task 1: Second built-in preset

**Files:** `src/lib/categories/profiles.ts`, `src/lib/categories/profiles.test.ts`

- [ ] **Step 1:** Write failing tests: `DOCUMENT_SCAN_PROFILE` has exactly the five labels and hints aligned, and `profilesForPreset(DOCUMENT_SCAN_PROFILE, existing, now)` keeps `exampleIds` for `documents`.
- [ ] **Step 2:** Run to see red, implement the constant, run to green.
- [ ] **Step 3:** Gate `bun run test src/lib/categories/profiles.test.ts`, `bun run typecheck`, `bun run lint`.
- [ ] **Step 4:** Human commits.

### Task 2: Preset picker dialog

**Files:** `src/lib/components/CategoryManager.svelte`, `tests/e2e/preset.spec.ts`, visual baselines

- [ ] **Step 1:** Replace the single button with `Use preset…`; the dialog shows radios for `Photo archive` and `Documents & scans` with one-line descriptions, a `Confirm` and `Cancel`. Default selection is photo archive. Confirm calls the existing apply path with the selected set.
- [ ] **Step 2:** Update `tests/e2e/preset.spec.ts` selectors to choose a preset before confirming; add a case that applies documents and asserts the five labels/hints, then photo-archive still works.
- [ ] **Step 3:** Regenerate visual baselines, run full `bun run test:e2e`, `bun run validate`, `bun run quality`, `git diff --check`.
- [ ] **Step 4:** Human commits.
