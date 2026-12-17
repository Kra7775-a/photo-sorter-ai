# PWA share target — design (2026-12-16)

## Intent

Let a phone share photos directly into the sorter. The app is already local-first and caches
thumbnails/embeddings; a Web Share Target is the last user-facing gap for mobile.

## Goals

- Register a `share_target` for image files in the web app manifest.
- Receive shared photos offline in the service worker and hand them to the existing
  `app.handleFiles()` path on `/app`.
- Preserve current PWA behavior: offline shell precache and runtime CacheFirst for the 26.9 MB ORT
  `.wasm`.

## Non-goals

- No server endpoint, no upload, no `/api` requests.
- No ZIP sharing from the OS (images only); no text/link sharing.
- No changes to ZIP/report/review/sync logic.

## Constraints

- MDN: receiving files requires `method: "POST"`, `enctype: "multipart/form-data"` and a `files`
  entry with `name` + `accept`. The POST must be handled in the service worker for offline use and
  answered with a 303 redirect.
- Current PWA uses `generateSW`; a custom SW requires `strategies: "injectManifest"` with
  `srcDir`/`filename` per vite-plugin-pwa docs. Keep all other PWA options unchanged.
- Custom SW must keep `precacheAndRoute(self.__WB_MANIFEST)` and the `.wasm` CacheFirst route. Use
  direct dependencies on `workbox-*` packages at the installed exact version (7.4.1).
- Shared files must not be persisted after consumption; Cache Storage entries are deleted once
  `/app` has handed them to the controller.
- English UI strings, guest flow with zero same-origin `/api` requests, no new secrets.

## Behavior

1. Manifest adds:
   `share_target: { action: "/share", method: "POST", enctype: "multipart/form-data", files: [
   { name: "photos", accept: ["image/*", ".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic", ".tiff"] }] }`.
2. `src/sw.ts`: on POST `/share`, read `formData().getAll("photos")`, write each File into a
   `share-inbox` Cache with headers carrying original name/type, write a small JSON manifest entry
   with the cache keys, and redirect 303 to `/app?share=1`. All other fetches go through Workbox
   precache/routes as before.
3. `AppPage.svelte` onMount: if `?share=1`, read the `share-inbox` manifest, reconstruct `File`
   objects, call `app.handleFiles(files)`, then delete every consumed cache entry and clear the
   query param with `replaceState`. Show a quiet message if the inbox is empty.
4. Inbox entries expire on consumption; if the app is never opened, stale entries remain in Cache
   Storage until the next share (documented limitation).

## Review Focus

- Built manifest contains the exact share_target declaration.
- Built service worker still precaches the shell and routes `.wasm` to CacheFirst.
- A simulated POST `/share` with image files results in photos reaching the sorter with no `/api`.
- Inbox entries are deleted after consumption; reload with `?share=1` does not re-import.
- Dev server still works; built static deploy keeps `public/_redirects`.

## Builder's calls

Exact cache name (recommended: `photo-sorter-share-inbox`) and whether to accept HEIC/TIFF in the
manifest (recommended: yes; the existing skip/report logic handles them).
