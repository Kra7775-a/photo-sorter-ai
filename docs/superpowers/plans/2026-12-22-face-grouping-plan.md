# Local Face Grouping Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Detect faces locally during an opt-in sort, group them into named people, and filter the library by one or two people.

**Architecture:** A dedicated face worker wraps Human (tfjs) so the ONNX model worker stays untouched. Descriptors land in a new v6 `faces` store, clusters and names in `people`. The library page drives clustering in a worker and renders person chips.

**Tech Stack:** @vladmandic/human 3.3.6, idb, Svelte 5, Tailwind v4 tokens, Bun tests, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-22-face-grouping-design.md`

## Global Constraints

- `@vladmandic/human@3.3.6` exact; no other dependency version changes.
- Face processing only in its own worker; the ONNX worker never imports Human.
- Opt-in switch, default off, persisted at `photo-sorter-detect-faces`; a face failure never aborts a sort.
- Models copied from the package to `static/models/human/` by a prepare script, excluded from PWA precache.
- IndexedDB v6 with `faces` and `people` stores; `src/lib/db.ts` is the only version owner.
- Descriptors Int8-quantized; similarity by cosine.
- No uploads, zero same-origin `/api` requests in guest flows.
- English strings, semantic tokens, 44px targets, visible focus, Svelte 5 runes.
- Git writes are blocked in opencode sessions: the human runs every commit step.

## Review Focus

- Switch off means zero face-worker calls and identical sorting.
- A worker error mid-sort is reported once and sorting completes.
- Faces map to the exact photo id even with repeated base names.
- Merge keeps every member; naming is deterministic.
- Person chips combine with year/camera/search without breaking object URLs.
- PWA precache excludes model files; guest E2E has zero `/api`.

---

### Task 1: Face worker and models

**Files:** `package.json`, `bun.lock`, `scripts/copy-human-models.ts` (new), `package.json` prepare,
`src/lib/faces/worker.ts` (new), `src/lib/faces/client.ts` (new), `client.test.ts`, `vite.config.ts`
(precache ignore), `.gitignore` if needed.

**Interfaces:** `detectFaces(image: Blob): Promise<FaceBox[]>` where
`FaceBox = { box: { x: number; y: number; width: number; height: number }; score: number; embedding: number[] }`;
`createFaceWorker(factory?): { detect(image: Blob): Promise<FaceBox[]>; dispose(): void }`.

- [ ] **Step 1:** Install exact Human, write the copy script (copies `models/**` to `static/models/human/`, idempotent) and wire it into `prepare`; add the folder to PWA `globIgnores` and `.gitignore`.
- [ ] **Step 2:** Failing tests for the client with an injected fake Worker: lazy creation, request/response by id, error response rejects, dispose terminates and rejects pending.
- [ ] **Step 3:** Implement `worker.ts` (Human config with face detector + description, `modelBasePath: "/models/human"`, message handler) and `client.ts` (Vite `new Worker(new URL(...), { type: "module" })`).
- [ ] **Step 4:** Run tests, typecheck, lint, arch; a browser smoke check that the worker loads models from the local path and returns one face for a portrait fixture.
- [ ] **Step 5:** Human commit.

### Task 2: v6 stores

**Files:** `src/lib/db.ts`, `db.test.ts`, `src/lib/faces/store.ts` (new), `store.test.ts`.

**Interfaces:** `FaceRecord = { photoId: string; runId: string; faces: FaceBox[]; createdAt: number }`;
`PersonRecord = { id: string; name: string; centroid: Int8Array; updatedAt: number }`;
`putFaces`, `allFaces`, `putPerson`, `allPeople`, `deletePerson`.

- [ ] **Step 1:** Failing tests: v5→v6 upgrade keeps data, new stores exist with keyPaths/indexes; face round trip; person rename/merge.
- [ ] **Step 2:** Bump `DB_VERSION` to 6 and add guarded stores in `db.ts` only; implement the store slice.
- [ ] **Step 3:** Tests, typecheck, lint, arch. Human commit.

### Task 3: Opt-in during sorting

**Files:** `src/lib/app/controller.ts`, `types.ts`, `src/lib/sorter/controller.ts`, tests,
`src/lib/pages/AppPage.svelte`, `src/lib/archive/sort.ts` only if a callback is needed.

- [ ] **Step 1:** Failing tests: switch off → face detect never called; switch on → each classified image is queued once and records are written with the correct photo id; a rejecting detector records one error and the sort still returns a run.
- [ ] **Step 2:** Persist the switch, pass a bounded face queue through sorter deps, write `faces` records from `onResult` when a face result arrives, expose `facesDone/facesTotal` in the snapshot and a short line in the sorting panel.
- [ ] **Step 3:** Full unit suite, `/app` E2E (switch off path must stay byte-identical), validate, quality. Human commit.

### Task 3b: Clustering worker for people

**Files:** `src/lib/faces/cluster.ts` (new), `cluster.test.ts`, `src/lib/faces/cluster.worker.ts`.

**Interfaces:** `clusterFaces(records: readonly FaceRecord[], threshold: number): { faces: number[]; photoIds: string[] }[]`.

- [ ] **Step 1:** Failing tests: two identical descriptors group, below threshold separate, transitive chains, empty input, deterministic order.
- [ ] **Step 2:** Implement agglomerative clustering (reuse the union-find idea from duplicates), run it in a worker.
- [ ] **Step 3:** Measure the threshold on real certificate/portrait photos and record it. Human commit.

### Task 4: People UI and filters

**Files:** `src/lib/pages/LibraryPage.svelte`, `src/lib/components/PersonCard.svelte` (new),
`src/lib/faces/filter.ts` (new) + test, `tests/e2e/faces.spec.ts` (new), baselines.

- [ ] **Step 1:** Failing tests for `photosForPeople(records, people, selectedIds)` (one person, two people intersection, empty selection = all).
- [ ] **Step 2:** People toggle: cluster, render cards with a representative thumbnail, count, name input, merge select; person chips filter the visible set; combine with year/camera/search.
- [ ] **Step 3:** E2E with seeded descriptors: name a cluster, filter by it, select two chips, zero `/api`; regenerate baselines if the library page changes.
- [ ] **Step 4:** Full gate `bun run test:e2e`, `bun run validate`, `bun run quality`, `bun run spell`, `git diff --check`. Human commit.
