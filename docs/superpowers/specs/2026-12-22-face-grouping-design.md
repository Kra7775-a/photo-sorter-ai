# Local face grouping — design (2026-12-22)

## Intent

"Find the New Year 2023 photo where I sit with my son" needs people, not just scenes. This adds
local face detection and identity grouping so a person can be named once and then filtered.

## Goals

- Opt-in face detection while sorting, storing one descriptor per detected face.
- Cluster descriptors into people in `/library`, let the user name/merge clusters.
- Filter library photos by person, including photos with two selected people.
- Everything local: no uploads, no server, models self-hosted.

## Non-goals

- Face detection on already sorted archives without the originals (only 128px thumbnails exist).
- Emotion/age/gender, body pose, live camera.
- Automatic naming or cloud matching.

## Constraints

- `@vladmandic/human@3.3.6` (MIT) provides detector + description embeddings and
  `human.match.similarity`. It bundles TensorFlow.js in its browser ESM build; this is a second ML
  runtime beside ONNX and must run only in its own worker.
- Face models ship inside the npm package; a prepare script copies them to
  `static/models/human/`, and PWA precache must ignore that folder (runtime-cached instead).
- Faces need original pixels: detection runs while `sortArchive` streams each image, never from
  thumbnails.
- Opt-in only (default off) because it adds time per photo; the sort must still finish if the
  face worker fails.
- IndexedDB version 6 adds `faces` and `people` stores; `src/lib/db.ts` stays the only owner.
- Descriptors are Int8-quantized like photo embeddings. All matching uses cosine.
- Svelte 5 runes, English strings, semantic tokens, 44px targets, visible focus.

## Behavior

1. `/app`: a `Detect people` switch (default off, persisted under `photo-sorter-detect-faces`).
2. During sorting, each classified image is queued (bounded) to `faces.worker.ts`; it returns
   `{ box, score, embedding }[]`. Records are written to `faces` keyed by `photoId` (the same
   `runId:archivedName` id as `photoIndex`). Progress appears in the sorting panel; failures are
   logged once and never abort the sort.
3. `/library`: a `People` toggle clusters all descriptors (in a worker) with cosine threshold
   measured on real photos, shows one card per cluster with a representative thumbnail and a
   count, and an input to name it (`Me`, `Son`, …). `people` stores `{ id, name, centroid }`;
   actions: rename, merge into another person.
4. Filters: a person chip filters photos containing that person; selecting two chips shows only
   photos containing both. Chips combine with year/camera filters and semantic search.
5. Deleting a person cluster only deletes the grouping, never photos.

## Review Focus

- Sort without the switch makes zero face-worker calls and is unchanged.
- Face worker failure mid-sort leaves sorting intact and reports one error.
- Descriptors are tied to the right photo id even when entries share a base name.
- Naming/merging is deterministic and a merged cluster keeps every member.
- Person filters do not break semantic search or the object URL lifecycle.
- PWA precache does not include the copied model files; offline face detection still works after
  the first runtime fetch.
- Guest flow makes zero same-origin `/api` requests.

## Builder's calls

Exact similarity threshold after measuring, cluster algorithm (agglomerative like duplicates),
queue bound, and whether model copy runs in `prepare` or a dedicated script.
