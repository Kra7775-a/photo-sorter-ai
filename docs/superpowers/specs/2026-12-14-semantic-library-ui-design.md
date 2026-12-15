# Semantic library UI — design (2026-12-14, phase 2/3)

## Intent

Make the vault from phase 1 useful: search the local photo collection by meaning and jump to
similar photos, entirely offline.

## Goals

- New `/library` route and page with a text search box and a grid of matching photos.
- «Find similar» on any result uses that photo's embedding as the query.
- Show source, category and score; open the original context in `/review` when available.

## Non-goals

- No server, no uploads, no rebuilding of old ZIPs from this page.
- No face recognition, geolocation or EXIF timeline (separate ideas).
- No classifier changes (phase 3).

## Constraints

- Depends on phase 1 vault. Queries run against local IndexedDB only; zero `/api` requests.
- Text queries need the same English-only text tower: add `embedText(query)` to the worker via a
  `query ↔ query-vector` protocol message; reuse the cached text model, never load a second one.
- Cosine similarity over Int8 embeddings; cap results at 60, allow pagination by offset.
- Images are thumbnails from the vault; no object URLs persisted beyond the page, revoked on
  destroy. Empty/malformed embeddings are skipped.
- Svelte 5 runes, semantic tokens, 44px targets, visible focus, reduced motion, English strings.
- Route files stay thin wrappers around `src/lib/pages/LibraryPage.svelte`; add a nav link in both
  headers.

## Review Focus

- Empty library shows a clear "Sort a ZIP first" state.
- A query with no matches does not break; no results is an explicit state.
- Text embedding uses the worker's existing model (no second ONNX session).
- «Find similar» works with a stored embedding and returns the source photo first or near-first.
- Visual baselines for empty `/app` and landing stay unchanged; add a `/library` visual case.

## Builder's calls

Exact result-card layout (recommended: the existing contact-sheet grid) and whether to show score
percentages (recommended: yes, one decimal).
