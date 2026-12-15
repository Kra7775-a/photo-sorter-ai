# Semantic Library (phases 1–2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist a compact embedding and thumbnail for every sorted photo, then expose offline semantic search and "find similar" in a new `/library` page.

**Architecture:** `src/lib/db.ts` gains a v4 `photoIndex` store. Sorting emits embeddings through the existing `onResult` callback; a library slice quantizes and stores them. A worker `query` message reuses the text tower for search; `/library` scores local records with cosine similarity. Phase 3 (corrections-aware classification) is deliberately out of scope.

**Tech Stack:** TypeScript, idb, Svelte 5, Tailwind v4 tokens, Bun tests, Playwright.

**Specs:** `docs/superpowers/specs/2026-12-14-semantic-vault-design.md` and
`docs/superpowers/specs/2026-12-14-semantic-library-ui-design.md`

## Global Constraints

- IndexedDB version becomes 4; all existing stores and data must survive upgrade. Only
  `src/lib/db.ts` owns the version/upgrade callback.
- Embeddings are Int8-quantized (×127); cosine divides by 127. English-only text tower.
- Thumbnails are 128px JPEG, best effort; a failed thumbnail must not fail sorting.
- No server or `/api` calls; photos and embeddings never leave the device.
- ZIP/report/review/sync behavior stays byte-for-byte unchanged.
- Svelte 5 runes, English strings, semantic tokens, 44px targets, visible focus, reduced motion.
- Git writes are blocked in opencode sessions: the human runs every commit step.

## Review Focus

- v3 → v4 upgrade keeps all data; duplicate `archivedName` in one run is handled — Task 1.
- Review items keep their existing embeddings; errors/non-images are not indexed — Task 2.
- Query uses the worker's cached text model, no second ONNX session — Task 3.
- Empty and no-match states are explicit; thumbnails are revoked per page — Task 4.
- Guest E2E has zero `/api` requests; visual baselines updated deliberately — Task 4.

---

### Task 1: Database v4 and index store

**Files:**
- Modify: `src/lib/db.ts`, `src/lib/db.test.ts`
- Create: `src/lib/library/types.ts`, `src/lib/library/store.ts`, `src/lib/library/store.test.ts`

**Interfaces:**
- `IndexedPhoto = { id, runId, source, archivedName, category, status, score, embedding: Int8Array, thumbnail?: Blob, createdAt }`
- `openPhotoIndex(): Promise<IDBPDatabase<PhotoDb>>`
- `putIndexedPhotos(records: readonly IndexedPhoto[]): Promise<void>`
- `allIndexedPhotos(): Promise<IndexedPhoto[]>`

- [ ] **Step 1: Write failing tests**

In `db.test.ts` assert version 4 and the `photoIndex` store with its keyPath/indexes. In
`store.test.ts` assert put/get round trip and that existing sync stores are unaffected. Run red.

- [ ] **Step 2: Implement**

Bump `DB_VERSION` to 4 and add the guarded `photoIndex` store in `db.ts` only. Implement the store
slice; no other schema consumer changes.

- [ ] **Step 3: Gate**

Run `bun run format`, `bun run test src/lib/db.test.ts src/lib/library/store.test.ts`,
`bun run typecheck`, `bun run lint`, `bun run arch:check`. Expected: green.

- [ ] **Step 4: Commit**

Human runs:
```bash
git add src/lib/db.ts src/lib/db.test.ts src/lib/library
git commit -m "feat: add local photo embedding index"
```

### Task 2: Capture embeddings during sorting

**Files:**
- Modify: `src/lib/archive/sort.ts`, `src/lib/archive/sort.test.ts`,
  `src/lib/app/controller.ts`, `src/lib/app/controller.test.ts`
- Create: `src/lib/library/quantize.ts`, `src/lib/library/quantize.test.ts`,
  `src/lib/library/thumbnail.ts`, `src/lib/library/thumbnail.test.ts`

**Interfaces:**
- `SortArchiveOptions.onResult?: (row: ReportRow, image?: Blob, embedding?: readonly number[]) => void`
- `quantizeEmbedding(values: readonly number[]): Int8Array`
- `makeThumbnail(image: Blob, size = 128): Promise<Blob | undefined>`

- [ ] **Step 1: Write failing tests**

Test quantization round trip/cosine error, thumbnail generation from a fixture image and graceful
failure, and that `onResult` receives the embedding for a classified entry. Run red.

- [ ] **Step 2: Implement**

Extend `onResult` only (callers that ignore the third arg stay valid). In the app controller,
buffer records and flush via `putIndexedPhotos`; include review items too. Use `Date.now()`/`uuid`
through existing deps where available.

- [ ] **Step 3: Gate**

Run `bun run format`, `bun run test src/lib/archive/sort.test.ts src/lib/library/quantize.test.ts src/lib/library/thumbnail.test.ts src/lib/app/controller.test.ts`,
`bun run typecheck`, `bun run lint`. Expected: green.

- [ ] **Step 4: Commit**

Human runs:
```bash
git add -A
git commit -m "feat: index every sorted photo with a local embedding"
```

### Task 3: Text query through the worker

**Files:**
- Modify: `src/lib/model/protocol.ts`, `src/lib/model/worker.ts`, `src/lib/model/engine.ts`,
  `src/lib/model/engine.test.ts`

**Interfaces:**
- `QueryRequest = { type: "query"; id: string; text: string }`
- `QueryVectorResponse = { type: "query-vector"; id: string; embedding: number[] }`
- `Engine.embedText(text: string): Promise<number[]>`

- [ ] **Step 1: Write failing test**

FakeWorker: query posts the right message, `query-vector` resolves, `error` rejects, stray id ignored.
Run red.

- [ ] **Step 2: Implement**

Worker uses the already loaded tokenizer + text model, mean-pools and normalizes the query vector;
no new ONNX session. Engine uses the same pending map as `classify`/`prepare`.

- [ ] **Step 3: Gate**

Run `bun run format`, `bun run test src/lib/model/engine.test.ts`, `bun run typecheck`,
`bun run lint`. Expected: green.

- [ ] **Step 4: Commit**

Human runs:
```bash
git add src/lib/model/protocol.ts src/lib/model/worker.ts src/lib/model/engine.ts src/lib/model/engine.test.ts
git commit -m "feat: embed text queries in the model worker"
```

### Task 4: Library page and E2E

**Files:**
- Create: `src/routes/library/+page.svelte`, `src/lib/pages/LibraryPage.svelte`,
  `src/lib/library/search.ts`, `src/lib/library/search.test.ts`
- Modify: `src/lib/components/AppHeader.svelte`, `src/lib/components/SiteHeader.svelte`,
  `tests/e2e/visual.spec.ts`, visual baselines, `README.md`, `AGENTS.md`

**Interfaces:**
- `searchIndexedPhotos(records: readonly IndexedPhoto[], query: Int8Array, limit = 60, offset = 0): IndexedPhoto[]`
- `findSimilar(records: readonly IndexedPhoto[], id: string, limit = 12): IndexedPhoto[]`

- [ ] **Step 1: Write failing tests**

Pure cosine ranking tests: query order, exclude self in `findSimilar`, skip empty embeddings,
limit/offset. Run red, then implement.

- [ ] **Step 2: Build the page**

`/library` has a search input (English placeholder), a result grid using existing contact-sheet
components/classes, explicit empty/no-match states, and a «Find similar» button per card. Object
URLs are page-scoped and revoked. Add Library links to both headers.

- [ ] **Step 3: E2E and docs**

Add a `/library` empty-state visual case; update landing/`app` baselines for the new nav link.
Describe the local library in README and the new route/DB version in AGENTS.md.

- [ ] **Step 4: Full gate**

Run `bun run format`, `bun run test`, `bun run test:e2e tests/e2e/visual.spec.ts --update-snapshots`,
`bun run test:e2e`, `bun run validate`, `bun run quality`, `git diff --check`. Expected: all green.

- [ ] **Step 5: Commit**

Human runs:
```bash
git add -A
git commit -m "feat: add offline semantic photo library"
```
Check `git status -sb` first.
