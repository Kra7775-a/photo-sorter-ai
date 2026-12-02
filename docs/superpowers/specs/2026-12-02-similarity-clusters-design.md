# Similarity clusters in review

Date: 2026-12-02
Status: awaiting approval

## Intent

The review queue still holds ~41% of real photos. Each row currently needs its own decision. The worker already computes a normalized image embedding for every classification and throws it away after softmax. Returning that embedding lets us group visually similar uncertain photos so one decision can cover many files.

## Goals

- Return the image embedding from worker classification without a second model pass.
- Persist it with review items in IndexedDB (local only).
- Group uncertain items by cosine similarity and let the user assign a category to a whole cluster.
- Keep individual review, plain-language explanations, corrected ZIP rebuild and guest behavior unchanged.

## Non-goals

- No new dependency, no server call, no photo upload, no change to model or thresholds.
- No automatic category assignment from clusters — the user confirms.
- No cross-run clustering or re-embedding of old runs.
- No change to `report.csv` columns or the ZIP rebuild contract.

## Constraints

- Bun only, exact dependency versions; Svelte 5 runes; semantic Tailwind tokens.
- `worker.ts` remains the only module importing `@huggingface/transformers`.
- Protocol changes in `protocol.ts` must stay consistent across engine, worker and tests.
- New `src/lib/**/*.ts` branches need tests (Stryker).
- Keep production files under 300 lines (`max-lines`).
- Old review items without embeddings must still render as individual rows.

## Decision

### Protocol and persistence

- `ClassifyResult` gains `embedding: number[]` (already normalized in the worker by `image_embeds.normalize()`).
- `ReviewDraft` and `ReviewItem` gain `embedding: number[]`. `capture.ts` passes the embedding from the classify result into the persisted item.
- IndexedDB schema stays at version 2: the new field is additive. Items created before this change have no embedding and are treated as singletons.

### Clustering module

- New pure `src/lib/review/cluster.ts`:
  - `export const CLUSTER_THRESHOLD = 0.82;`
  - `export type ReviewCluster = { id: string; items: ReviewItem[]; centroid: number[] };`
  - `clusterItems(items: readonly ReviewItem[]): ReviewCluster[]` — filters to unresolved items only (`category === null`), then greedy leader clustering over normalized embeddings using dot product as cosine similarity; items without embeddings or with empty vectors become singleton clusters; stable order by original item order. Resolved items are never included in a cluster, so "Assign all to…" cannot overwrite a previous decision.
- `cluster.test.ts` pins: identical embeddings cluster together; unrelated vectors split; threshold boundary; missing/empty embedding is singleton; centroid is normalized; order stability.

### UI

- `ReviewPage.svelte` gets a "Group similar photos" toggle (default on when embeddings exist). When on, the list renders clusters: a cluster header with count and a `<select>` "Assign all to…" plus the existing individual rows underneath. A single-item cluster renders exactly as today.
- Pagination counts clusters when clustering is on, items otherwise; the 44px touch targets, focus rings and plain-language explanations stay.
- Assigning a cluster calls `controller.setCategory(id, category)` for each item in the cluster in one pass; `saved` reset logic from the critique fix stays.
- To keep `ReviewPage.svelte` under 300 lines, cluster row markup moves to a small `src/lib/components/ReviewCluster.svelte` UI-shell component if needed; it may import only review types and the UI kit.

### Rebuild

No change: rebuild still uses `archivedName` + `category` from each ReviewItem, so cluster assignment is just many ordinary category edits.

## Verification

- `engine.test.ts` updated for the new `embedding` field; worker batch path returns one embedding per image.
- `cluster.test.ts`, `capture`/store tests updated for the new field.
- E2E review flow: upload the existing fixture to confirm the embedding field reaches IndexedDB and the toggle renders; multi-item cluster assignment is verified by seeding IndexedDB in the test with two or three synthetic unresolved items with near-identical embeddings, reusing the existing ZIP fixture blob for rebuild. No new binary fixture is required. Pure `cluster.test.ts` covers threshold/singleton ordering; an E2E assertion checks that a resolved item is not overwritten by cluster assignment.
- `bun run test:coverage`, `bun run matrix`, `bun run test:mutation:diff` after implementation.
- `validate`, `quality`, `test:e2e`, `diff --check` green.

## Builder latitude

- Exact threshold name and whether the toggle is a Switch or Button; keep 0.82 default.
- Whether the cluster UI lives in ReviewPage or a new component; prefer a component if the page approaches 300 lines.
