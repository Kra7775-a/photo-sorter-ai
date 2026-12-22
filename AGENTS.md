# AGENTS.md

Local-first photo sorter: SvelteKit 3 SPA (Svelte 5 + Vite), MobileCLIP in a Web Worker, optional Bun/Elysia API for opt-in metadata sync. Photos are never uploaded; no `.env` files are committed. Product details and the ZIP contract are in `README.md`.

## Commands

- Bun only; `bunfig.toml` sets `exact = true` — keep exact dependency versions.
- Use `bun vite`, not `bun --bun vite`: Bun 1.4.4 cannot import `node:module.findPackageJSON`, needed by `@vite-pwa/sveltekit`.
- `bun run dev` — Vite on :3000, `strictPort` (fails if busy). `bun run dev:all` — Vite + API on :3001, `/api` proxied from 3000.
- Required gate: `bun run validate` = `format:check → lint → arch:check → typecheck → check → test → build`. `typecheck` is `bun check --no-script -b`; `check` is `svelte-check`; both are required.
- Single test: `bun test src/lib/archive/sort.test.ts`; by name: `bun test -t "writes the report"`. Prefer `bun run test …` to keep `--conditions=browser --isolate`; bare `bun test` fails Svelte component tests. `--pass-with-no-tests` means a filename typo exits 0.
- `bun run test:coverage` — 90% lines/functions, `coverage/lcov.info`. `bun run test:e2e` — Playwright, 1 worker; update baselines with `bun run test:e2e --update-snapshots`; install Chromium once with `bun x playwright install chromium`.
- `bun run test:mutation` (full) / `bun run test:mutation:diff` (incremental); `bun run matrix` regenerates `docs/quality/test-matrix.md` from fresh coverage + mutation reports.
- `bun run quality` is separate from `validate`: jscpd/knip/cspell/secretlint/markdownlint. `bun run sast` prints a fallback if Semgrep is absent (CI always runs it). `bun run hooks:install` installs Lefthook fast pre-commit checks.
- `bun run bench:sort [zipPath]` — Playwright timing benchmark, default `/home/kramarich/Загрузки/val.zip`; needs port 3000 free unless `BENCH_BASE_URL` is set; never kills foreign servers; starts only `bun vite` because guest sorting makes no `/api` calls. `VITE_BATCH_SIZE` overrides batch size (1–64, fallback 8).
- CI: `.github/workflows/quality.yml` and `security.yml`. `bun run validate` remains the required local gate.

## Architecture

- `src/routes/+layout.svelte` is the composition root: one `AppController`, `view` in `$state.raw` via `src/lib/app/context.ts`, one `start()`/`stop()`, PWA registration. Route files are thin wrappers around pages in `src/lib/pages/`; UI shells live in `src/lib/components/*`; ZIP/file orchestration lives in the tested `src/lib/sorter/controller.ts`. Routes: `/`, `/sign-in`, `/app`, `/review`, `/library`, `/help`, `/privacy`, `/about`. Guests can deep-link `/app`, `/review` and `/library` with zero `/api` requests; the server-set readable `photo-sorter-session=1` hint cookie identifies returning users because better-auth's own cookie is HttpOnly.
- Main thread reaches the model only through `src/lib/model/engine.ts`; `worker.ts` is the only module importing `@huggingface/transformers`. The worker queue is sequential (ONNX sessions are not reentrant). Protocol messages: `classify ↔ result`, `classify-batch ↔ batch-result`, `prepare ↔ ready`, `query ↔ query-vector`, global `progress` without `id`; change shapes in `protocol.ts` consistently. `engine.prepare()` warms the model on user intent; readiness lives in `SorterSnapshot.modelReady`/`preparingModel`.
- `sortArchive` reads one ZIP entry at a time and streams output via `client-zip`. Images are classified in batches (`BATCH_SIZE`, default 8; `VITE_BATCH_SIZE` overrides); `hints` from category profiles go to text embeddings; callers without `classifyBatch` fall back to per-image classification. `onResult` emits each report row live; `src/lib/sorter/live-rows.ts` keeps a 12-row thumbnail window with cumulative counts and revokes URLs on eviction, new sort, failure and dispose. `@zip.js/zip.js` is lazy-loaded from `zip-core-native` with a local type shim. Do not switch to in-memory extraction.
- ZIP contract: category folders, ` (2)` dedup, `report.csv` with BOM + CRLF and `archived_name` after `source`; HEIC/TIFF and non-images are skipped, errors go into the report. Update tests and README on behavior changes.
- IndexedDB `photo-sorter-sync` is shared at version 6 by sync, review, categories, the local photo index and the face stores (`faces`, `people`); `src/lib/db.ts` owns the version and the single idempotent upgrade callback, so bumping it happens there only. `src/lib/review/` owns review items + the sorted ZIP blob, `capture.ts` buffers drafts until a successful sort, `rebuild.ts` rewrites the archive without re-running the model. Never send review data to the server; thumbnail object URLs are per-page and revoked.
- `src/lib/library/` owns `photoIndex` (`IndexedPhoto` with an Int8 embedding quantized ×127 and an optional 128px JPEG thumbnail), the best-effort capture during sorting, cosine ranking (`search.ts`) and the shared store. `/library` searches through `AppController.searchLibrary`, which calls `engine.embedText()` on the same worker as sorting — the `query`/`query-vector` protocol reuses the cached English text tower, never a second ONNX session. `findSimilar` excludes the source photo; results cap at 60/12. Empty and no-match states are explicit; thumbnail object URLs are page-scoped and revoked on change and destroy. No library data or query is sent to the server.
- `src/lib/categories/` owns local profiles (label, English hint, derived example ids) and corrections. `hints.ts` aligns hints with active labels; `insights.ts` summarizes top confusions. Sync still sends only plain `string[]` labels. `CategoryManager.svelte` edits profiles, calls `app.updateLabels` for label changes, and uses `store.rename` to migrate history.
- `review/cluster.ts` groups only unresolved items by cosine similarity (`CLUSTER_THRESHOLD = 0.82`); resolved items are never overwritten. Model: `Xenova/mobileclip_b` q8 (~145 MB), English-only text tower — categories and prompts stay English.
- PWA precaches the shell; the 26.9 MB ORT `.wasm` is cached at runtime because it exceeds Cloudflare's 25 MB precache limit. `dist/` is a static deploy; keep `public/_redirects` (`/* /index.html 200`) and the Bun server HTML fallback.

## Conventions

- Svelte 5 runes only (`$state`, `$derived`); no `export let` or `$:`. SvelteKit 3 config lives in `vite.config.ts` inside `withPwa()` — there is no `svelte.config.js`.
- Tailwind v4 via `@tailwindcss/vite`; use semantic tokens from `src/app.css` (`text-ink`, `bg-panel`, `bg-accent`, `border-line`, …), never raw colors or hex.
- Formatting is oxfmt, linting is type-aware oxlint — not Prettier/ESLint. `bun run format` sorts imports and Tailwind classes.
- `.agents/skills/*` are vendored via `skills-lock.json`; don't hand-edit. They are excluded from lint, format and Tailwind.
- Coverage only counts modules imported by tests; `worker.ts` and configs are skipped in `bunfig.toml`, `.svelte` files are compiled by `svelte-loader.ts`. New branches in `model/`, `archive/`, `review/` and `categories/` need tests; verify the worker and UI in the browser.
- Code, identifiers, comments and UI strings are English; category labels must remain English.
