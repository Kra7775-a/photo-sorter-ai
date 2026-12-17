# PWA Share Target Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Accept photos shared from the OS into the local sorter through a PWA share target, offline.

**Spec:** `docs/superpowers/specs/2026-12-16-share-target-design.md`

## Global Constraints

- No server endpoint, no uploads, no same-origin `/api` requests in the guest flow.
- Keep shell precache and `.wasm` CacheFirst runtime caching exactly as today.
- Version switch to `injectManifest` only; all other PWA options unchanged.
- Workbox packages pinned at the installed exact version 7.4.1; no other version changes.
- Share inbox is consumed and deleted; English strings, semantic tokens, visible focus.
- Git writes are blocked in opencode sessions: the human runs every commit step.

## Review Focus

- Built manifest has the exact share_target action/method/enctype/files declaration.
- Custom SW still precaches the shell and routes `.wasm` to CacheFirst.
- Simulated POST `/share` with image files reaches the sorter with zero `/api`.
- Inbox entries deleted after consumption; reload with `?share=1` does not re-import.
- `bun run dev` still works after the PWA strategy change.

---

### Task 1: Custom service worker and manifest

**Files:**
- Modify: `package.json`, `bun.lock`, `vite.config.ts`
- Create: `src/sw.ts`, `src/lib/app/share.ts`, `src/lib/app/share.test.ts`

**Interfaces:**
- `SHARE_CACHE = "photo-sorter-share-inbox"`
- `writeSharedFiles(files: readonly File[]): Promise<void>`
- `readSharedFiles(): Promise<File[]>`
- `clearSharedFiles(): Promise<void>`

- [ ] **Step 1: Add dependencies**

Run `bun add --exact workbox-precaching@7.4.1 workbox-routing@7.4.1 workbox-strategies@7.4.1`.
No other versions change.

- [ ] **Step 2: Implement share inbox**

Pure Cache Storage helpers with tests: write files with name/type headers plus a JSON manifest,
read them back as File objects, clear both. TDD: red → green.

- [ ] **Step 3: Switch PWA strategy**

Set `strategies: "injectManifest"`, `srcDir: "src"`, `filename: "sw.ts"`. In `src/sw.ts` call
`precacheAndRoute(self.__WB_MANIFEST)`, register `CacheFirst` for `/\.wasm$/`, and add a `fetch`
handler for POST `/share` that writes files, redirects 303 to `/app?share=1`, and leaves all other
requests alone. Add the manifest `share_target` declaration from the spec.

- [ ] **Step 4: Verify build**

Run `bun run build`; assert `dist/manifest.webmanifest` contains share_target and `dist/sw.js`
contains the share handler, precache call and wasm route. Run `bun run validate` and
`bun run typecheck`.

- [ ] **Step 5: Commit**

Human runs:
```bash
git add package.json bun.lock vite.config.ts src/sw.ts src/lib/app/share.ts src/lib/app/share.test.ts
git commit -m "feat: add PWA share target service worker"
```

### Task 2: Consume shared files in the app

**Files:**
- Modify: `src/lib/app/controller.ts`, `src/lib/app/types.ts`, `src/lib/pages/AppPage.svelte`,
  `tests/e2e/photo-flow.spec.ts`

**Interfaces:**
- `AppController.consumeSharedFiles(): Promise<number>` — returns the number of imported files.

- [ ] **Step 1: Wire the controller**

`consumeSharedFiles()` calls `readSharedFiles()`, passes them to `handleFiles`, then
`clearSharedFiles()`. Failures are reported through the existing `recordError` path; an empty inbox
is a no-op returning 0. Unit-test with mocks.

- [ ] **Step 2: Trigger from AppPage**

On mount, if `location.search` contains `share=1`, call `app.consumeSharedFiles()` and clear the
query param with `replaceState`. Show a quiet message when 0 files were found. No CTA/layout change.

- [ ] **Step 3: E2E on built dist**

Add a Playwright check that serves `dist/` statically, registers the SW, POSTs a FormData with one
image to `/share`, follows the 303, and asserts the photo appears in results with zero `/api`
requests and no duplicate import after reload. Keep dev-server E2E intact.

- [ ] **Step 4: Full gate and commit**

Run `bun run format`, `bun run test`, `bun run test:e2e`, `bun run validate`, `bun run quality`,
`bun run spell`, `git diff --check`. Human commits with explicit paths.
