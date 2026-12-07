# User Convenience Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users drop photos or a ZIP directly onto the sorter and keep their category list across reloads.

**Architecture:** A pure file-classification helper feeds the existing `SourcePicker` callbacks; the app controller persists the label text through its injected storage. No server, service worker or model changes.

**Tech Stack:** Svelte 5 runes, TypeScript, Bun tests, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-user-convenience-design.md`

## Global Constraints

- Keep native file inputs and their locators: `input[accept="image/*"]`,
  `input[accept=".zip,application/zip"]`.
- One ZIP per drop; if both ZIP and images are dropped, only the ZIP is processed.
- Ignore drops while `disabled` is true; always `preventDefault` on drop over the zone.
- Storage key `photo-sorter-labels`; sanitize stored text (trim, drop empties, dedupe, preserve
  order); fall back to `DEFAULT_LABELS` when invalid.
- Sync `onSettings` overwrites and re-persists the stored list.
- English strings, semantic tokens, 44px targets, no layout shift, Svelte 5 runes.
- Guest E2E still makes zero `/api` requests; no photo uploads.
- Git writes are blocked in opencode sessions: the human runs every commit step.

## Review Focus

- Malformed stored labels must not break startup — Task 1.
- A mixed drop processes only one archive, never two operations — Task 2.
- Drops while busy are ignored — Task 2.
- Guest labels survive reload; sync settings still win — Task 1.
- Existing `setInputFiles` E2E flows stay green — Task 2.

---

### Task 1: Remembered labels

**Files:**
- Modify: `src/lib/app/controller.ts`, `src/lib/app/controller.test.ts`

**Interfaces:**
- Produces: storage-backed `labelsText` initialization and writes via the existing
  `deps.storage` interface. No new public API.

- [ ] **Step 1: Write failing tests**

In `controller.test.ts`: (a) seed storage with `"people\n nature \npeople\n\n"` and assert the
first snapshot's `labelsText` is `"people\nnature"`; (b) call `updateLabels("a\nb")` and assert
storage was set; (c) emit sync settings with `["x","y"]` and assert both snapshot and storage are
`"x\ny"`; (d) seed empty/invalid text and assert the default list. Use the existing storage mock.

- [ ] **Step 2: Run to verify failure**

Run: `bun run test src/lib/app/controller.test.ts`
Expected: FAIL on the new expectations.

- [ ] **Step 3: Implement**

Add `LABELS_STORAGE_KEY = "photo-sorter-labels"` and a small local `readStoredLabels()` that
sanitizes via the same rules as `labels()`. Initialize `labelsText` from it; write in
`updateLabels()` (both branches) and in the sync `onSettings` callback. Do not change sync payload
shape (still `string[]`).

- [ ] **Step 4: Run gate**

Run: `bun run format`, `bun run test src/lib/app/controller.test.ts`, `bun run typecheck`,
`bun run lint`. Expected: green.

- [ ] **Step 5: Commit**

Human runs:
```bash
git add src/lib/app/controller.ts src/lib/app/controller.test.ts
git commit -m "feat: remember the local category list across reloads"
```

### Task 2: Drag and drop

**Files:**
- Create: `src/lib/app/drop.ts`, `src/lib/app/drop.test.ts`
- Modify: `src/lib/components/SourcePicker.svelte`, `tests/e2e/photo-flow.spec.ts`

**Interfaces:**
- Produces: `classifyDroppedFiles(files: readonly File[]): { archive?: File; images: File[] }`.
- Consumes: existing `onFiles`/`onArchive` props.

- [ ] **Step 1: Write failing tests**

In `drop.test.ts`: assert archive detection by `.zip` name and MIME, image detection by MIME and
extension, unknown files ignored, and a mixed drop returning only the archive plus images (the
caller will use the archive). TDD: run before implementation and see it fail.

- [ ] **Step 2: Implement helper**

ZIP when `name.toLowerCase().endsWith(".zip")` or MIME `application/zip`; images when MIME starts
with `image/` or a common image extension; ignore everything else. Preserve input order.

- [ ] **Step 3: Wire the drop zone**

In `SourcePicker.svelte`, add `ondragenter`/`ondragover` (preventDefault, set `dragging`),
`ondragleave`/`ondrop` (clear). On drop when not disabled: run the helper; if `archive`, call
`onArchive(archive)`; else if images, call `onFiles(images)`. Add a quiet dashed accent border
while dragging and an always-visible "Drop photos or a ZIP here" line. Keep existing buttons.

- [ ] **Step 4: E2E and gate**

Extend `tests/e2e/photo-flow.spec.ts` with a drop of one image via Playwright `DataTransfer` and
assert the photo appears in results; keep the existing `setInputFiles` tests. Run `bun run test`,
`bun run test:e2e tests/e2e/photo-flow.spec.ts`, `bun run validate`, `bun run quality`,
`git diff --check`. Expected: all green, zero `/api` requests.

- [ ] **Step 5: Commit**

Human runs:
```bash
git add -A
git commit -m "feat: accept dropped photos and ZIPs in the sorter"
```
Check `git status -sb` first.
