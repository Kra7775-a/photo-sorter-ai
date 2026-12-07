# Drag & drop and remembered categories — design (2026-12-07)

## Intent

Two small gaps hurt first-time use: the landing already says users can "drop a ZIP archive into the
sorter", but only a file picker exists; and a guest who edits categories or applies the
photo-archive preset loses that list on reload because `labelsText` always starts from
`DEFAULT_LABELS`.

## Goals

- Dropping images or one ZIP on the source picker starts the same flows as the file inputs.
- A guest's label list survives reloads; signed-in sync settings still win when they arrive.

## Non-goals

- No OS share target, no service worker changes, no new dependencies.
- No change to classification, ZIP contract, review or hints storage (hints already live in
  IndexedDB).
- No multi-archive queue: one ZIP at a time, as today.

## Constraints

- Keep both native file inputs for keyboard/screen-reader/E2E `setInputFiles`.
- Drag events must `preventDefault` and not navigate away when a file is dropped outside the
  drop zone; only the source picker is a drop target.
- Local storage key: `photo-sorter-labels`; value is the newline-separated label text. Malformed or
  empty stored values fall back to `DEFAULT_LABELS`.
- `onSettings` from sync may overwrite the stored list; persist that too so local and server state
  agree.
- English strings, semantic tokens, 44px targets, no layout shift, Svelte 5 runes.

## Behavior

1. `src/lib/app/controller.ts`: initialize `labelsText` from `deps.storage.getItem("photo-sorter-labels")`
   with validation; write it in `updateLabels()` and in the sync `onSettings` callback.
2. `src/lib/app/drop.ts`: pure `classifyDroppedFiles(files: readonly File[])` returning
   `{ archive?: File; images: File[] }`. ZIP by `.zip` name or `application/zip`; images by MIME
   type or common image extensions; unknown files are ignored.
3. `SourcePicker.svelte`: `ondragover`/`ondragenter` set a local `dragging` flag and prevent default;
   `ondragleave`/`ondrop` clear it. On drop, call the helper: if an archive exists, call
   `onArchive(archive)`; otherwise, if images exist, call `onFiles(images)`. Show a quiet dashed
   accent border and a visible "Drop photos or a ZIP here" line while idle/dragging.
4. Disabled state still rejects drops (no new processing while busy).

## Review Focus

- Stored label text with duplicates/empty lines must be sanitized; no crash on bad storage.
- A mixed drop (ZIP + images) must process only the ZIP and not start two operations.
- Drops while `disabled` are ignored.
- After reload, guest labels equal what was set; with sync settings, server labels win.
- Existing guest E2E still makes zero `/api` requests.

## Builder's calls

Exact drop-zone wording and whether to accept HEIC/TIFF on drop by extension (recommended: accept
by extension, let the existing skip logic report them).
