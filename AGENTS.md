# AGENTS.md

Browser-based photo sorter: SvelteKit 3 SPA (Svelte 5 + Vite), MobileCLIP runs in a Web Worker. Optional Bun server for opt-in metadata sync (no photos are uploaded, no env files are committed). Product details, the route map and the ZIP contract are in `README.md`.

## Commands

- Package manager: Bun only (`bun.lock`). `bunfig.toml` sets `exact = true`: don't replace exact dependency versions with ranges.
- `bun run dev` — Vite at `http://localhost:3000`; `strictPort` is on, so dev fails if the port is already in use.
- `bun run dev:all` — Vite + Bun API in one process group; `/api` is proxied from 3000 to 3001.
- `bun run validate` — required gate: `format:check → lint → arch:check → typecheck → check → test → build`. Run it before considering work done.
- `bun run arch:check` — dependency-cruiser rules in `.dependency-cruiser.cjs`; `arch:graph` prints the dependency graph.
- Single file: `bun test src/lib/archive/sort.test.ts`; single test: `bun test -t "writes the report"`. Tests use `bun:test`, live next to the code, `*.test.ts`.
- `bun run test:coverage` — 90% lines/functions threshold. UI kit component tests live beside their components as `Component.svelte.test.ts`, use Bun's browser conditions + happy-dom via `svelte-loader.ts`, and run with `--isolate`. Feature shells are verified with svelte-check and E2E and can get component tests later.
- `bun run test:e2e` — Playwright flows in `tests/e2e/`; install Chromium with `bun x playwright install chromium` once. Sorter flows start on `/app`; navigation/auth flows also use `/`, `/sign-in`, `/help`, `/privacy` and `/about`. Update baselines with `bun run test:e2e --update-snapshots`.
- `bun run bench:sort [zipPath]` — Playwright ZIP-sorting timing benchmark; default ZIP `/home/kramarich/Загрузки/val.zip`, JSON reports in `reports/bench/` (gitignored). `VITE_BATCH_SIZE` sets the batch size (1–64, fallback 8); `BENCH_BASE_URL` reuses a running app. Without it, port 3000 must be free — the script never kills a foreign server. It starts only `bun vite` (guest sorting makes no `/api` requests) and stops it in `finally`.
- `bun run test:mutation` — full Stryker run (`--force`); `bun run test:mutation:diff` — incremental run with JSON reports in `reports/mutation/`. `bun run matrix` regenerates `docs/quality/test-matrix.md` from the coverage and mutation reports.
- `bun run typecheck` — built-in `bun check --no-script -b` (project references), not `tsc`. `bun run check` — separate `svelte-check`. Both are required.
- `bun run quality` — local duplication/unused/spelling/secrets/docs checks. `bun run sast` — Semgrep if installed locally (CI always runs it). `bun run hooks:install` — install Lefthook pre-commit hooks (fast checks only).
- CI lives in `.github/workflows` (`quality.yml`, `security.yml`); `bun run validate` remains the required local gate.

## Architecture

- `src/routes/+layout.svelte` is the composition root: one `AppController` for the whole SPA, `view` in `$state.raw` provided via `src/lib/app/context.ts`, `start()`/`stop()` once, PWA registration. Thin route wrappers in `src/routes/` render page components from `src/lib/pages/`; UI logic lives in `src/lib/components/*`, file/ZIP orchestration in the tested `src/lib/sorter/controller.ts`. `/` is the landing page, `/sign-in` the auth page, `/app` the sorter, `/review` the local review queue; `/help`, `/privacy`, `/about` are content pages. Guests can deep-link `/app` and `/review` with no auth redirect and zero `/api` requests; a returning user is detected by the server-set readable `photo-sorter-session=1` hint cookie (better-auth's own session cookie is HttpOnly) and redirects from `/sign-in` to `/app`.
- The main thread talks to the model only through `src/lib/model/engine.ts`; `worker.ts` is the only place that actually imports `@huggingface/transformers`. Don't pull the library into the main thread.
- The worker processes requests sequentially (`queue`): ONNX sessions are not reentrant, so a batch is one message with one vision forward. `progress` messages are global, without `id`; `result`/`error` and `batch-result`/`error` are matched by `id` (`classify` ↔ `result`, `classify-batch` ↔ `batch-result`). Message shapes are in `protocol.ts` — change them consistently.
- `sortArchive` reads the ZIP one file at a time and streams the result via `client-zip`. Decoded images are classified in batches of `BATCH_SIZE` (8 by default, `VITE_BATCH_SIZE` overrides it) through one worker vision forward, emitted in original order; callers without a `classifyBatch` callback fall back to per-image classification. `@zip.js/zip.js` is lazy-loaded from `zip-core-native`; `zip-core.d.ts` is a local type shim for that subpath. Don't replace streaming with in-memory extraction.
- ZIP contract: category folders, name deduplication with ` (2)`, `report.csv` with BOM and CRLF and the `archived_name` column after `source`; HEIC/TIFF and non-images are skipped, errors go into the report. If you change behavior, update tests and README.
- `src/lib/review/` owns the persistent review queue: IndexedDB v2 stores review items plus the sorted ZIP blob; `capture.ts` buffers drafts until a successful sort, `rebuild.ts` rewrites the archive without re-running the model, and `controller.ts` drives the guest-safe `/review` page with its own store connection. Never send review data to the server; object URLs for thumbnails are per-page and revoked on change/unmount.
- `cluster.ts` groups only unresolved items (`category === null`) by cosine similarity of their normalized embeddings (`CLUSTER_THRESHOLD = 0.82`); missing or empty embeddings and resolved items are singletons/non-members. The `/review` page's "Group similar photos" toggle defaults on when any item has an embedding, renders `ReviewCluster.svelte` headers with a deterministic `c-N` id and "Assign all to…", and calls the page's `setCategory` for each unresolved member so resolved items are never overwritten. Rows live in `ReviewRow.svelte`; individual skip/expand/save behavior is unchanged.
- The `Xenova/mobileclip_b` model (q8, ~145 MB) is downloaded from Hugging Face on first run and cached by the browser. The text encoder is English-only: categories must be English, prompt `a photo of <label>`. The UI is English, but categories must not be translated.
- The PWA precaches the shell; the ORT `.wasm` (26.9 MB) is cached at runtime because it exceeds Cloudflare's 25 MB limit. `dist/` is a static deploy; keep `public/_redirects` (`/* /index.html 200`) and the Bun server's HTML fallback so `/app` and other deep links work.

## Conventions

- Svelte 5 runes only (`$state`, `$derived`): `runes: true` is set in `vite.config.ts` inside `withPwa()`. Don't write new code in legacy syntax (`export let`, `$:`).
- Tailwind v4 via `@tailwindcss/vite`. Colors are semantic tokens from `src/app.css` (`text-ink`, `bg-panel`, `bg-accent`, `border-line`, …) with light/dark values already provided. Don't add raw colors or hex.
- Formatting is oxfmt (`.oxfmtrc.json`), linting is type-aware oxlint. These are not Prettier or ESLint: don't add their configs. `bun run format` sorts imports and Tailwind classes.
- `.agents/skills/*` are vendored skills tracked by `skills-lock.json`; don't edit them by hand. They are excluded from lint/format/Tailwind. Use these skills when working with Svelte and Transformers.js.
- Coverage only counts modules imported by tests; `worker.ts` and config files are skipped in `bunfig.toml`, while `.svelte` components are compiled by `svelte-loader.ts` and included when their tests import them. New branches in `engine.ts`, `ranking.ts`, `archive/*` need tests; verify the worker and UI in the browser.
- Test scripts use `--pass-with-no-tests`: a typo in the filter or file name exits 0 with no tests run.
- Code, identifiers, and comments are English; UI strings are English.
