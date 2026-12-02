# Shared IndexedDB bootstrap — design (2026-12-02)

## Intent

`categories/store.ts`, `review/store.ts` and `sync/store.ts` each copy the same 31-line
`openDB(DB_NAME, 3, { upgrade })` block. jscpd reports three clones. A version bump currently
requires editing three callbacks and updating AGENTS.md accordingly. The goal is one place for
the database name, version and schema creation.

## Goals

- One exported opener that creates the shared v3 schema idempotently.
- All three store modules use it and keep their own typed `DBSchema` definitions.
- Version/schema changes happen in one file.

## Non-goals

- Removing the two remaining clones between `categories/store.ts` and `review/controller.ts`
  (`addExample`, `deleteCorrections`). That requires a separate architecture decision about
  letting the review slice import the categories store.
- Any IndexedDB schema or version change: remains version 3 with the same seven stores.
- Changing the public store interfaces or their behavior.

## Constraints

- `DB_NAME = "photo-sorter-sync"`, `DB_VERSION = 3`, seven stores: `runs` (keyPath
  `clientRunId`), `settings`, `outbox`, `reviewItems` (keyPath `id`, index `byRun` on `runId`),
  `reviewArchives`, `categories` (keyPath `label`), `corrections` (keyPath `id`, index `byRun`
  on `runId`).
- Every `createObjectStore` stays guarded by `objectStoreNames.contains`, so order of opening
  does not matter.
- Arch rules `review-scope` and `sync-scope` must gain a narrow exception for `src/lib/db.ts`;
  no other slice boundary changes.
- Bun only; no dependency, schema, sync or UI changes. Code and comments English.
- AGENTS.md must stop saying a version bump requires updating every store's upgrade callback.

## Approach considered

Each store keeps its own `DBSchema` type because the value types differ per slice. Only the
generic opener is shared: `openLocalDb<Schema>()` calls `openDB<Schema>(DB_NAME, DB_VERSION, {
upgrade: upgradeSchema })`. The upgrade function uses the DOM `IDBDatabase` type so no slice's
value types leak into it. A test opens the database and asserts all seven stores exist and the
version is 3; existing store tests cover the per-slice behavior unchanged.

## Builder's calls

File name (`src/lib/db.ts` recommended) and whether to export the constants separately or only
via the opener (recommended: export both for tests and documentation).
