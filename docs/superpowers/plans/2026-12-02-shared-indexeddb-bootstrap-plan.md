# Shared IndexedDB Bootstrap Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace three duplicated IndexedDB openers with one shared bootstrap while keeping schema version 3 and all slice-specific typed stores intact.

**Architecture:** A new root-level `src/lib/db.ts` owns the database name, version and the idempotent upgrade callback. Each slice keeps its own `DBSchema` type and calls the generic opener; only the import boundary for `review` and `sync` is widened.

**Tech Stack:** TypeScript, `idb`, Bun tests, dependency-cruiser, jscpd.

**Spec:** `docs/superpowers/specs/2026-12-02-shared-indexeddb-bootstrap-design.md`

## Global Constraints

- `DB_NAME = "photo-sorter-sync"`, `DB_VERSION = 3`.
- Seven stores with the exact key paths and indexes listed in the spec; every creation guarded by
  `objectStoreNames.contains`.
- No schema or version change; no change to `CategoryStore`, `ReviewStore` or `SyncStore`
  interfaces or behavior.
- `review-scope` and `sync-scope` gain only a `src/lib/db.ts` exception; no other arch rule
  changes.
- AGENTS.md must say the version/schema lives in `src/lib/db.ts`.
- Bun only, exact dependency versions, English code/comments, no secrets or `.env` edits.
- Git writes are blocked in opencode sessions: the human runs every commit step.

## Review Focus

- Opening from any slice first must still create all seven stores — test in Task 1.
- Version must remain exactly 3 — test in Task 1.
- A second open must not re-create stores or throw — test in Task 1.
- The arch exceptions must be narrow enough that importing any other root module still fails —
  Task 2 runs `arch:check` and inspects the diff.
- jscpd must no longer report the three 31-line upgrade clones — Task 2 runs `bun run dup`.

---

### Task 1: Shared opener

**Files:**
- Create: `src/lib/db.ts`
- Test: `src/lib/db.test.ts`

**Interfaces:**
- Produces: `DB_NAME`, `DB_VERSION`, and
  `openLocalDb<Schema extends DBSchema>(): Promise<IDBPDatabase<Schema>>`.

- [ ] **Step 1: Write the failing test**

Create `src/lib/db.test.ts` with `import "fake-indexeddb/auto"`. Assert:
1. `DB_NAME === "photo-sorter-sync"` and `DB_VERSION === 3`.
2. After `await openLocalDb()`, the database version is 3 and `Array.from(db.objectStoreNames)`
   contains exactly `runs`, `settings`, `outbox`, `reviewItems`, `reviewArchives`, `categories`,
   `corrections`.
3. `runs.keyPath === "clientRunId"`, `categories.keyPath === "label"`,
   `reviewItems.keyPath === "id"` with index `byRun`, `corrections.keyPath === "id"` with index
   `byRun`.
4. A second `await openLocalDb()` succeeds and still reports seven stores.

- [ ] **Step 2: Run it to verify it fails**

Run: `bun run test src/lib/db.test.ts`
Expected: FAIL — module `./db` does not exist.

- [ ] **Step 3: Implement `src/lib/db.ts`**

Export the two constants. Define `function upgradeSchema(database: IDBDatabase): void` containing
the seven guarded `createObjectStore` calls and index creations verbatim from `categories/store.ts`.
Export `openLocalDb<Schema extends DBSchema>()` delegating to
`openDB<Schema>(DB_NAME, DB_VERSION, { upgrade: upgradeSchema })`. Use a type-only import for
`DBSchema`/`IDBPDatabase`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun run test src/lib/db.test.ts`
Expected: PASS — 3 tests (the four required checks are grouped into these three cases).

- [ ] **Step 5: Commit**

Human runs:
```bash
git add src/lib/db.ts src/lib/db.test.ts
git commit -m "refactor: share IndexedDB bootstrap across slices"
```

### Task 2: Migrate the three stores

**Files:**
- Modify: `src/lib/categories/store.ts`, `src/lib/review/store.ts`, `src/lib/sync/store.ts`
- Modify: `.dependency-cruiser.cjs`, `AGENTS.md`

**Interfaces:**
- Consumes: `openLocalDb` and constants from Task 1.
- Produces: unchanged public store APIs.

- [ ] **Step 1: Replace the openers**

In each store remove local `DB_NAME`/`DB_VERSION` and the `upgrade` block; import
`openLocalDb` from `../db` (or `./db` for a root-level file) and call
`await openLocalDb<SliceDb>()`. Keep each slice's `DBSchema` type unchanged. Do not touch the
returned store implementations.

- [ ] **Step 2: Widen the two arch exceptions**

In `.dependency-cruiser.cjs`, add `|^src/lib/db[.]ts$` to the `pathNot` expressions of
`review-scope` and `sync-scope` only.

- [ ] **Step 3: Update AGENTS.md**

Replace the claim that a version bump requires updating every store's upgrade callback with the
fact that `src/lib/db.ts` owns the version and schema.

- [ ] **Step 4: Run store tests and architecture check**

Run: `bun run test src/lib/categories/store.test.ts src/lib/sync/store.test.ts src/lib/review/controller.test.ts`
Run: `bun run arch:check`
Expected: all pass; no dependency violations.

- [ ] **Step 5: Verify duplication is gone**

Run: `bun run dup`
Expected: no `categories/store.ts` ↔ `review/store.ts` or `categories/store.ts` ↔
`sync/store.ts` 31-line clones. The two `categories/store.ts` ↔ `review/controller.ts` clones
may remain and are explicitly out of scope.

- [ ] **Step 6: Full gate**

Run: `bun run validate`, `bun run quality`, `git diff --check`
Expected: all exit 0.

- [ ] **Step 7: Commit**

Human runs:
```bash
git add -A
git commit -m "refactor: use shared IndexedDB opener in all stores"
```
Check `git status -sb` before adding all files.
