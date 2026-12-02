# Similarity Clusters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Group uncertain review photos by embedding similarity so one category decision can cover several files without touching already resolved items.

**Architecture:** The worker returns the normalized image embedding in `ClassifyResult`; `capture.ts` persists it with each `ReviewItem`. A pure `cluster.ts` groups unresolved items by cosine similarity; `ReviewPage` renders cluster headers with "Assign all to…" while keeping individual rows and the existing rebuild path.

**Tech Stack:** Bun tests, Transformers.js normalized embeddings, IndexedDB v2, Svelte 5 runes, Playwright, Stryker.

**Spec:** `docs/superpowers/specs/2026-12-02-similarity-clusters-design.md`

## Global Constraints

- Bun only, exact dependency versions; no new dependency.
- Code/identifiers/comments English; UI strings English; semantic Tailwind tokens only.
- New `src/lib/**/*.ts` branches need tests (Stryker).
- Production files stay under 300 lines.
- Old review items without embedding become singleton rows (no migration).
- Resolved items (`category !== null`) are never clustered or overwritten.
- No commits without explicit approval.
- Final gates: `validate`, `quality`, `test:e2e`, `test:mutation:diff`, `matrix`.

## Review Focus

1. Embedding must survive worker → engine → sort → review capture — Task 1 and 2 tests.
2. Resolved items must not be overwritten by cluster assignment — Task 3 and 4 tests.
3. Missing/empty embeddings must not break clustering — Task 3 tests.
4. Rebuild must still use `archivedName` + `category` — Task 4 E2E.
5. Old DB items and fixture without embedding still render — Task 4 E2E/unit.

---

### Task 1: Return embedding from the model

**Files:**
- Modify: `src/lib/model/protocol.ts`, `src/lib/model/worker.ts`, `src/lib/model/engine.test.ts`
- Other `ClassifyResult` fixtures across tests as needed for typecheck.

**Interfaces:**
- Produces: `ClassifyResult.embedding: number[]` (normalized); worker batch path returns one embedding per image.

- [ ] **Step 1: Write failing tests**

Update `engine.test.ts`: single `result` response must carry `embedding`; batch results carry one embedding each; stray-id handling unchanged. Add an assertion that worker responses match the protocol shape.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test src/lib/model/engine.test.ts`
Expected: FAIL — missing field in fixtures/protocol.

- [ ] **Step 3: Implement protocol and worker**

Add `embedding` to `ClassifyResult`. In `classify()` and `classifyBatch()`, take `image_embeds.normalize().tolist()[i]` and include it in each result. Keep all else unchanged. Update fixtures minimally so typecheck passes.

- [ ] **Step 4: Verify**

Run: `bun test src/lib/model/engine.test.ts`, `bun run test`, `bun run check`, `bun run typecheck`, `bun run lint`, `bun run arch:check`. Expected: PASS.

### Task 2: Persist embedding with review items

**Files:**
- Modify: `src/lib/review/types.ts`, `src/lib/review/capture.ts`, `src/lib/review/store.test.ts`, `src/lib/archive/sort.test.ts`, affected test fixtures.
- Modify `src/lib/archive/sort.ts` only if needed to forward the result embedding into `ReviewDraft`.

**Interfaces:**
- Consumes: `ClassifyResult.embedding` from Task 1.
- Produces: `ReviewDraft.embedding: number[]`, `ReviewItem.embedding: number[]`; `capture.commit` stores them unchanged.

- [ ] **Step 1: Write failing tests**

In `sort.test.ts`, a review draft carries the `embedding` from the classify stub. In `capture`/store tests, `putRun` receives items with embeddings. Legacy items without `embedding` are still accepted by the store (schema additive).

- [ ] **Step 2: Run tests to verify they fail**

Expected: FAIL — field missing.

- [ ] **Step 3: Implement**

Add the field to types; pass `result.embedding` in `classifiedEntry`'s `onReview` call; include it in `ReviewItem` construction in `capture.ts`. No DB version bump.

- [ ] **Step 4: Verify**

Run relevant test files plus `bun run check`, `bun run typecheck`, `bun run lint`, `bun run arch:check`. Expected: PASS.

### Task 3: Pure clustering module

**Files:**
- Create: `src/lib/review/cluster.ts`, `src/lib/review/cluster.test.ts`

**Interfaces:**
- Produces: `CLUSTER_THRESHOLD = 0.82`; `ReviewCluster = { id: string; items: ReviewItem[]; centroid: number[] }`; `clusterItems(items: readonly ReviewItem[]): ReviewCluster[]`.

- [ ] **Step 1: Write failing tests**

Cases: identical normalized vectors form one cluster; orthogonal vectors split; similarity just above/below 0.82; missing/empty embedding → singleton; resolved items excluded; centroid normalized; stable original order; cluster id deterministic (e.g. `c-${index}`).

- [ ] **Step 2: Run tests to verify they fail**

Expected: FAIL — module missing.

- [ ] **Step 3: Implement**

Greedy leader clustering over normalized embeddings using dot product; filter `category === null`; singletons for missing/empty vectors; centroid computed as mean then normalized. Keep pure and under 300 lines.

- [ ] **Step 4: Verify**

Run `bun test src/lib/review/cluster.test.ts`, `bun run lint`, `bun run check`, `bun run typecheck`, `bun run arch:check`. Expected: PASS.

### Task 4: Review UI and E2E

**Files:**
- Create if needed: `src/lib/components/ReviewCluster.svelte`
- Modify: `src/lib/pages/ReviewPage.svelte`, `tests/e2e/review.spec.ts`, `README.md`, `AGENTS.md`
- Modify `.dependency-cruiser.cjs` only if arch:check requires the new component.

**Interfaces:**
- Consumes: `clusterItems`, `ReviewCluster` from Task 3.
- Produces: "Group similar photos" toggle; cluster header with count and "Assign all to…" select; individual rows unchanged.

- [ ] **Step 1: Implement UI**

Add a toggle (default on when any embedding exists). When on, render clusters of unresolved items first, then resolved items as ordinary rows. Cluster assignment calls the page's local `setCategory` for each item in that cluster so `saved` reset stays. Pagination counts clusters when clustering is on, items otherwise. Keep all critique fixes (error alert, plain-language explanation, one Skip, Confirm Clear). Keep `ReviewPage.svelte` under 300 lines by moving cluster markup to `ReviewCluster.svelte` if needed.

- [ ] **Step 2: Extend E2E**

Existing fixture upload still asserts the embedding reaches IndexedDB and the toggle renders. Seed IndexedDB in the test with two or three synthetic unresolved items with near-identical embeddings (reuse the existing ZIP fixture blob for rebuild), assert they form one cluster, assign a category once, and verify all seeded rows changed and a resolved seed row was untouched. Rebuild download still works.

- [ ] **Step 3: Docs and gates**

Document clustering and the 0.82 threshold in README/AGENTS. Run `bun run format`, `bun run quality`, `bun run validate`, `bun run test:e2e`, `git diff --check`. Expected: green.

### Task 5: Coverage and mutation

- [ ] **Step 1:** Run `bun run test:coverage`, `bun run test:mutation:diff`, `bun run matrix`.
- [ ] **Step 2:** Confirm mutation score above 60 and the matrix includes `cluster.ts`; show final diff. Do not commit.

## Self-Review Notes

- Spec coverage: protocol → Task 1; persistence → Task 2; clustering → Task 3; UI/E2E → Task 4; quality → Task 5.
- Review Focus items have owning tests.
- No commits are built into the tasks.
