# Semantic vault — design (2026-12-14, phase 1/3)

## Intent

Sorting already computes a CLIP embedding for every image, then throws it away for photos that do
not land in review. Persist a compact embedding plus a thumbnail for every sorted photo so later
phases can search by meaning and learn from corrections. No server, no uploads.

## Goals

- Extend IndexedDB to version 4 with a local `photoIndex` store.
- Capture the embedding emitted during `sortArchive` and write it with a small thumbnail.
- Keep the ZIP/report/review/sync behavior byte-for-byte unchanged.

## Non-goals

- No UI (phase 2), no classifier changes (phase 3), no removal of existing stores/data.
- No full-size image storage; only thumbnails. No `.env`/secret changes.

## Constraints

- `src/lib/db.ts` owns the version and the single upgrade callback; add the new store there and bump
  `DB_VERSION` to 4. All existing `createObjectStore` calls stay guarded.
- Record shape: `{ id, runId, source, archivedName, category, status, score, embedding: Int8Array,
  thumbnail?: Blob, createdAt }`; id is `runId + ":" + archivedName`.
- Quantize normalized embeddings to Int8 by multiplying by 127; cosine search can divide back by
  127. Roughly 0.5 KB per 512-dim vector.
- Thumbnail: 128px JPEG generated from the image Blob via canvas; if decoding fails, store no
  thumbnail — indexing still succeeds.
- Capture via a third optional argument of `SortArchiveOptions.onResult`:
  `embedding?: readonly number[]`. Existing callers ignore it.
- Writes are batched (at most BATCH_SIZE records per transaction) so memory stays bounded.

## Review Focus

- A v3 database upgrades to v4 with no data loss.
- Non-images/errors are not indexed; review items keep their existing embeddings.
- Failed thumbnail generation does not fail the sort.
- Duplicate `archivedName` within a run does not overwrite the wrong record.
- Coverage for the new store and quantization; E2E guest flow still makes zero `/api` requests.

## Builder's calls

Exact id scheme (recommended above) and whether to index review items too (recommended: yes, same
record path, status `review`).
