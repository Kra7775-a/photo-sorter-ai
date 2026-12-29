# AI Photo Sorter

A browser-based photo sorter that groups photos by category. The model runs locally: images never leave your device. The server is optional — it is only needed for accounts and for syncing metadata between devices.

## Stack

- SvelteKit 3 in SPA mode + Svelte 5 (runes) + TypeScript + Vite
- Tailwind CSS v4
- [Transformers.js](https://github.com/huggingface/transformers.js) + ONNX Runtime Web (WASM)
- MobileCLIP-B `Xenova/mobileclip_b`, int8 (~145 MB)
- Web Worker for inference
- ZIP without a server: `@zip.js/zip.js` reads the archive, `client-zip` builds the new one
- PWA (`@vite-pwa/sveltekit`): offline shell and cached model weights after the first load,
  installable on a device
- Bun, oxlint, oxfmt, svelte-check, `bun test`

The two variable Fontsource faces (Fraunces for headings, IBM Plex Sans for body text) are imported
explicitly from their `wght.css` entrypoints in `src/routes/+layout.svelte`. Each face declares
several `@font-face` rules with `unicode-range`, so the browser downloads only the subsets whose
code points actually appear on the page: the multiple `.woff2` files emitted into the build are not
all network downloads, and no font is fetched from a CDN.

## Run

```bash
bun install
bun run dev        # http://localhost:3000 (client only)
bun run dev:all    # client + API in one command, /api → localhost:3001
bun run dev:server # API only on :3001
bun run build      # production build into dist/
bun run preview    # preview the build locally
bun run test:coverage  # coverage (text + coverage/lcov.info)
bun run test:mutation     # full mutation tests (Stryker + Bun, ~15 min)
bun run test:mutation:diff # incremental mutation tests (changed mutants only)
bun run test:e2e       # Playwright E2E + visual regression
bun run bench:sort     # measure ZIP sorting in Chromium → reports/bench/*.json
bun run arch:check     # dependency-cruiser architecture rules
bun run arch:graph     # dependency graph (Mermaid)
```

`dev:all` needs the same env variables as the server (`SYNC_MASTER_KEY`,
`BETTER_AUTH_SECRET`); without them the server exits immediately. `BETTER_AUTH_URL`
defaults to `http://localhost:3000` so better-auth cookies work through the Vite proxy.

Full check before committing:

```bash
bun run validate   # format:check + lint + arch:check + typecheck + check + test + build
```

## Routes

SvelteKit owns routing and layouts; the app is a client-only SPA (`ssr = false`,
`adapter-static` with an `index.html` fallback). There is no hand-written router.

| Path       | Page      | Purpose                                                        |
| ---------- | --------- | -------------------------------------------------------------- |
| `/`        | Landing   | Public intro; "Try without account" opens `/app`                |
| `/sign-in` | Sign in   | Sign in / sign up, "Continue as guest" → `/app`                 |
| `/app`     | Sorter    | Guest-first photo/ZIP sorting, history and the account chip     |
| `/review`  | Review    | Local review queue: assign categories and rebuild the ZIP       |
| `/library` | Library   | Offline semantic search over locally indexed photos             |
| `/help`    | Help      | Categories, ZIP contract, first run and offline use             |
| `/privacy` | Privacy   | The shared privacy statement                                    |
| `/about`   | About     | Project, stack and model limitations                            |

Guests can open `/app` directly and sort without an account: sync stays off and no
`/api` request is made unless the readable `photo-sorter-session=1` hint cookie
exists. `/review` and `/library` are guest-accessible too and never call `/api`. An account exists
only for opt-in metadata sync. A returning user on
`/sign-in` redirects to `/app`. One `AppController` lives in
`src/routes/+layout.svelte` for the whole SPA, so the loaded model and local history
survive navigation between routes.

The production output stays in `dist/`. `public/_redirects` contains
`/* /index.html 200` for static hosts such as Cloudflare Pages, and the Bun server
serves `dist/index.html` for non-API paths. Keep both so deep links like `/app`
work in production.

Quality and security tools (run separately, not part of `validate`):

```bash
bun run quality       # duplication, unused code, spelling, secrets, docs style
bun run sast          # Semgrep if installed locally; CI always runs it
bun run hooks:install # install Lefthook pre-commit hooks (fast checks only)
bun run matrix        # regenerate docs/quality/test-matrix.md from coverage + mutation reports
```

`bun run matrix` needs fresh `bun run test:coverage` and `bun run test:mutation` reports. It maps
modules to test files by convention and documents the generated test matrix; with
`coverageAnalysis: "off"`, Stryker cannot reliably attribute a mutant to a specific test file.

Lefthook's pre-commit hook runs `format:check`, `lint`, `arch:check`, `secrets` and `spell`;
the full `validate`, E2E and mutation suites stay explicit. The Semgrep rules in `.semgrep.yml`
forbid `eval`/`Function` in TypeScript source and `innerHTML` assignments in `src/**`.

Bun only counts coverage for modules imported by tests. `worker.ts` and entry points are
excluded in `bunfig.toml`; Svelte components are compiled by `svelte-loader.ts` and their
component tests are included in the report. The percentages therefore cover modules that
have tests.

Component tests use Bun's `--conditions=browser`, a `.svelte` compiler preload
(`svelte-loader.ts`) and `happy-dom`; `@testing-library/svelte` mounts components locally.
UI kit components have component tests next to them as `Component.svelte.test.ts`, with shared
DOM setup in `component-test.ts`. Feature shells are verified with svelte-check and E2E and can
get component tests later. Tests run with `--isolate`, so per-file DOM registration cannot leak
into server or archive tests.

Mutation tests are run with `bun run test:mutation` (full, `--force`) or
`bun run test:mutation:diff` (`--incremental`). Stryker uses the unofficial
`stryker-mutator-bun-runner`; a local patch in `patches/` adapts it to Bun 1.4 (which no
longer prints per-line results in non-TTY mode and no longer understands the old output
format). The `json` reporter writes machine-readable results to `reports/mutation/mutation.json`;
`scripts/mutation.ts` also copies timestamped snapshots into `reports/mutation/history/` so runs do
not overwrite each other. The HTML report is at `reports/mutation/mutation.html`; the `break`
threshold in `stryker.conf.json` is 60%.

Incremental mode reuses results from `reports/stryker-incremental.json`. Because `coverageAnalysis`
is `off`, it reliably detects changed mutants but cannot reliably tell which tests changed — run the
full command before releases and the diff command during development.

Architecture is enforced by dependency-cruiser (`arch:check`, included in `validate`). Its
rules in `.dependency-cruiser.cjs` encode the decisions in `docs/adr/0001-vertical-slices-architecture.md`
(vertical slices, thin root layout) and `docs/adr/0002-sveltekit-spa.md` (SvelteKit SPA routing):
cycles, `src ↔ server`, domain → UI, UI leaf, feature-scope leaks, component scope, pages outside the root layout acting as a composition root, no client barrel imports and server route/bootstrap separation are all forbidden. `arch:graph` prints a Mermaid graph of the current dependencies.

Playwright lives in `tests/e2e/` with fixtures in `tests/fixtures/`; it starts `dev:all`
itself. Sorter flows start at `/app`; the review flow goes from `/app` to `/review`,
and navigation/auth flows also use `/`, `/sign-in`, `/help`, `/privacy` and `/about`.
Visual baselines capture `main` on
`/app` (the sorter empty state), `/` (the landing page) and `/library` (the empty
local library) in the dark desktop, light desktop and dark mobile variants. First run after cloning:
`bun x playwright install chromium`, then `bun run test:e2e --update-snapshots` to
create the visual baselines.

## CI

Two GitHub Actions workflows run on push and pull requests to `main`:

- `quality.yml` — `bun run validate` on Bun 1.4.4 plus `dup`, `unused`, `spell`, `secrets` and `docs:lint`.
- `security.yml` — CodeQL, Semgrep (pinned `semgrep==1.186.0`), gitleaks and TruffleHog, with full git history for the secret scanners. It also runs weekly and can be triggered manually.

External services are deliberately deferred: `renovate.json` and `sonar-project.properties` are
committed but inactive. Renovate needs the GitHub App installed, SonarCloud needs a token and real
`sonar.organization`/project key, and GitGuardian needs its GitHub App and credentials. No tokens
are stored in this repository; the workflows use only `GITHUB_TOKEN`.

## How it works

1. The user enters categories (one per line, English only).
2. The worker lazily loads two MobileCLIP towers: text and vision. Loading starts on intent —
   hovering or focusing **Try without account** on the landing page, or opening `/app` — and the
   UI shows `Preparing model: N%` followed by `Model ready — sorting starts immediately`. A failed
   prefetch never blocks a later sort: the next classify retries the download.
3. Labels are turned into `a photo of <label>` prompts (plus `a photo of <label>, <hint>` for categories with a local hint) and cached by set.
4. The photo embedding is compared with the label embeddings, softmax produces probabilities,
   and the UI shows the top 3.
5. The first run downloads ~145 MB (cached by the browser); after that inference takes
   hundreds of milliseconds on WASM.

### ZIP archives

You can select a `.zip` instead of individual photos. The archive is read one file at a time
(without unpacking everything into memory), each image is classified, and a new
`*-sorted.zip` archive is assembled:

- photos are placed into folders named after the category (`people/`, `nature/`, …);
- uncertain photos go to `review/` instead of a likely-wrong category: when the top score is
  below `0.55` or the gap to the runner-up is below `0.15`;
- exact duplicates (identical SHA-256 of the bytes) and near-duplicates (embedding cosine at or
  above `0.97`) are kept but written under `duplicates/` with the usual ` (2)` suffix. The report
  row keeps `candidate`, `score` and `margin`, sets `category` to `duplicates`, keeps status
  `sorted` so counts stay consistent, and puts `exact duplicate of <original archived_name>` or
  `near-duplicate of <original archived_name>` into `error`;
- photos routed to `review/` are exempt from duplicate detection: neither a review photo nor its
  lookalike is moved to `duplicates/`, so review items are never lost;
- only the file name is used; the original directories inside the archive are not preserved;
- duplicate names get a ` (2)`, ` (3)` suffix;
- `report.csv` at the root has a UTF-8 BOM and CRLF line endings; its header is
  `source,archived_name,category,score,margin,candidate,runner_up,status,error`, with
  scores and margins written to 4 decimals. `archived_name` is the exact entry name in
  the ZIP (for example `review/photo (2).jpg`) and lets a review rebuild map a file back
  to its report row;
- status is `sorted`, `review`, `skipped` or `error`; `candidate`, `runner_up` and `margin`
  record why an image was deferred;
- non-images and files that fail to decode are not copied, but are listed in the report;
- HEIC/TIFF are skipped: the browser cannot decode them.

Images are classified in batches of 8: the worker handles one batch per message with a
single vision forward and stays sequential (ONNX sessions are not reentrant). Callers
that don't provide a batch callback keep the per-image classification path.

While sorting, the page shows cumulative sorted/review/skipped/error counts and a strip of the
last 12 thumbnails with their categories. Each report row is emitted as soon as it is produced;
only the thumbnail window is bounded, and its object URLs are revoked on eviction, a new run, a
failed sort and disposal. The final ZIP is still published only after the whole archive is
processed. Synced run metadata carries an optional `review` count, so runs recorded before the
review bucket existed stay valid.

### Review workflow

Uncertain images are captured during sorting and persisted locally in IndexedDB together with
the sorted ZIP. When a run has review items, a **Review** link appears in the app header and a
direct link appears in the archive result card. The `/review` page shows them 50 at a time: a
compact row has a thumbnail, source name, candidate with score, runner-up, a category selector
and **Skip**; clicking the row expands a larger preview with the exact score and margin.

Each uncertain image carries the normalized embedding the worker computed during sorting. When
a run has embeddings, **Group similar photos** is on by default: unresolved items are greedily
grouped by cosine similarity at a threshold of **0.82**. Each cluster shows a count
("2 similar photos" / "1 photo"), a deterministic id (`Cluster c-0`) and an **Assign all to…**
select that applies one category to every unresolved item in that cluster in one pass. Items
without embeddings stay single-photo rows, and already resolved items are not clustered, so
"Assign all to…" cannot overwrite an earlier decision. Pagination counts clusters while grouping
is on and items while it is off.

**Save & rebuild ZIP** persists the decisions, moves assigned images out of `review/` into their
chosen folders, rewrites `report.csv` and downloads the corrected archive. **Export report.csv**
downloads the current review decisions as CSV, and **Save only** persists without rebuilding.
After a successful rebuild, **Clear review data** removes the stored items and archive. The
rebuild never re-runs the model and never uploads photos. Runs created before `archived_name`
was added cannot be rebuilt; the page shows an explanatory empty state when the stored archive
is missing.

### Local library

Every sorted or uncertain photo is also added to a local `photoIndex` store with an
Int8-quantized copy of its embedding (values multiplied by 127) and a best-effort
128px JPEG thumbnail. Skipped files, errors and photos without an embedding are not
indexed, and a failed thumbnail never fails the sort. Nothing is uploaded.

`/library` searches that index offline. The text you type is embedded by the same
MobileCLIP text tower the worker already loaded for sorting — a `query` message
reuses the cached model instead of loading a second one. Records are ranked by
cosine similarity over the stored bytes after dividing each by 127, capped at 60 results
with an offset for pagination. **Find similar** uses a result's stored embedding as
the query, excludes that photo itself and returns up to 12 similar photos. Ties keep a
deterministic order. An empty library shows a "Sort a ZIP first" state, and a query
with no hits shows an explicit no-match state. Thumbnails are object URLs scoped to
the page and revoked when the results change or the page closes.

Capture dates come from EXIF (`DateTimeOriginal`, then `CreateDate`, then
`ModifyDate`), together with camera, GPS and pixel size when present. Days are grouped
in the viewer's local time zone, so a photo taken near midnight can land on the
neighboring day for viewers in another zone. A **Duplicates** toggle clusters the index
by embedding similarity and shows each group with its count; the app never deletes the
original files.

An **Events** toggle beside **Duplicates** and **People** groups the visible dated photos
into events instead of calendar days (mutually exclusive with Duplicates). A new event
starts after a gap of at least 6 hours between consecutive photos, or when a photo is more
than 5 km from the most recent GPS-bearing photo in the event; missing GPS on one side
never splits by distance. Because the split uses EXIF timestamps, a celebration crossing
midnight stays one event. Each card shows a date label (one day or a range), photo count,
named people in the event and a preview; opening a card narrows the grid to that event, and
**All events** returns to the list. Photos without a valid capture date stay visible in an
**Undated** section below the events instead of disappearing. Year, camera, people and
semantic filters narrow the events without splitting one evening. Grouping is pure and local,
with no model, database schema or server change.

The index lives in the same shared IndexedDB database (version 6) as profiles and
review data; queries and thumbnails stay on the device and a guest visit makes zero
`/api` requests.

### People and faces

The **Detect people** switch on `/app` is off by default. When it is on, every sorted
photo also goes through a local face detector and descriptor model (Human) in its own
worker, with at most two detections in flight and a bounded waiting queue; faces that
cannot be processed in time are counted as skipped. A failure is reported once and never
aborts the sort. Models are self-hosted and cached by the service worker after first use.

`/library` can then cluster those descriptors into people (union-find over cosine
similarity, computed in a worker). Each cluster card shows a preview, its counts and a
name field; naming stores the person locally, merging moves every member into the target,
and deleting a grouping removes only the grouping, never the photos. Named people appear
as chips: one chip filters to that person, two or more keep only photos containing all of
them, combined with the year, camera and semantic filters. Descriptors, names and clusters
stay in this browser and are never uploaded.

### Why English labels

MobileCLIP's text encoder is English-only. Russian words produce almost random results
(a photo of a cat ends up under "nature" instead of "animals"). The `a photo of ` template
noticeably improves short labels like `cat`. Hints must be English for the same reason.

### Category manager, hints and insights

The **Categories** card on `/app` has one row per label: an editable label, an English hint,
the number of local examples and a delete button, plus **+ Add category**. Renaming a label
migrates its profile key and rewrites `from`/`to` in earlier corrections; deleting removes the
profile but keeps the correction history. The plain label list is still available under
**Advanced: edit labels as text**. Every label change calls `app.updateLabels`, so sync settings
keep a plain `string[]` and never carry hints or examples.

The opt-in **Use preset…** button offers two built-in sets after a **Replace categories?**
confirmation: **Photo archive** (the seven labels and English hints measured for photo archives) and
**Documents & scans** (`documents`, `screenshots`, `receipts`, `handwritten`, `photographs` for
certificates, scans and text-heavy images). Cancel leaves everything as it was; confirming
overwrites every label's hint, keeps learned example counts for labels that remain and leaves
unused profiles in the local store. Nothing is uploaded or sent to the server.

**Save current as preset** stores the current labels and hints under a name in this browser
(`localStorage`, at most 12). Saved presets appear as chips that can be applied or deleted after
confirmation; applying one goes through the same path as the built-in presets, so learned
examples and corrections survive. Presets are local only and are never synced.

Measured on 200 certificate images (8 forms, 5 formats, 5 resolutions): with **Documents & scans**
140 of 160 decodable images land in `documents` and 7 of 8 forms are fully consistent; one form is
consistently read as `screenshots`, and 40 TIFF files are skipped. Narrowing the hints did not
change that, so the misread form is a model confusion, best fixed by one review correction.

Profiles live in the shared IndexedDB (version 6) as `{ label, hint, exampleIds, updatedAt }`.
A non-empty hint adds one prompt per label, `a photo of <label>, <hint>`, alongside the four
base prompts; an empty hint reproduces the old embeddings exactly. Moving an uncertain photo
from its suggested category to another one in `/review` records a correction and adds its item
id to the target profile's `exampleIds` — the manager shows only the count, never the image.
Skip/`null`, staying on the same category and resetting to the suggestion are not corrections;
a cluster assignment records one correction per item. With at least three corrections for a
category, their embeddings form a local prototype that is blended 70/30 with that category's text
embedding during later sorts. The measured gain and its limits are in
`docs/quality/accuracy-report-2026-12-15-prototypes.md`; prototypes never leave the device.

**Category insights** on `/app` shows the three most frequent confusions in plain English, each
with a suggested hint for the category the photos were moved to. The card is refreshed on every
visit to `/app`, so returning from `/review` picks up new corrections. Profiles, hints, example
ids, corrections and insights are local only: no hint, example or photo is uploaded, and opt-in
sync still sends only the label list.

### Hints and label fit

Hints change which category wins, but do not by themselves shrink the review queue. On 200
images from a generic photo collection, descriptive hints with the default labels left review
at 52/200 and only moved photos from `nature` to `animals`. Replacing `documents` and
`screenshots` with `architecture` and `art` also left review at 52; the combination reduced it
to 39/200 (19.5%). The default labels stay general-purpose: if an archive has no screenshots or
documents, replace those labels with classes it actually contains before writing hints.

## Sort benchmark

`bun run bench:sort [zipPath]` opens `/app` in Chromium, uploads the ZIP and measures
the time until the sorted archive appears. Without `zipPath` it uses
`/home/kramarich/Загрузки/val.zip` (~102 MB, 3925 images). Every run writes a
timestamped `reports/bench/sort-<timestamp>.json` with elapsed time, UI counts,
console errors, batch size and the Chromium version. `reports/` is gitignored, so
no benchmark data is committed.

`VITE_BATCH_SIZE` is the build-time batch size used by the app under test (1–64;
invalid values fall back to 8):

```bash
VITE_BATCH_SIZE=16 bun run bench:sort /home/kramarich/Загрузки/val.zip
```

Without `BENCH_BASE_URL` the script checks port 3000 first and fails with a clear
message if it is busy — it never stops a foreign server. Set
`BENCH_BASE_URL=http://localhost:3000` (or another origin) to reuse a running app:
no server is started and the batch size is whatever that app was built with. When
it does start one, it runs only `bun vite`, not `dev:all`: guest sorting makes no
`/api` requests, so no API process or env variables are needed. The server is
stopped when the benchmark ends.

## Structure

```
src/
  app.html                SvelteKit document shell
  app.css                 Tailwind and semantic OKLCH tokens
  routes/
    +layout.ts            SPA mode (ssr = false, prerender = false)
    +layout.svelte        root layout: one AppController, context, PWA registration
    +page.svelte          landing page wrapper
    sign-in/, app/, review/, library/, help/, privacy/, about/  thin route wrappers
    +error.svelte         not-found page
  lib/pages/              page components rendered by the route wrappers
  lib/library/
    search.ts             cosine ranking and "find similar" + tests
    store.ts, types.ts    photoIndex store (IndexedDB v6) and record shape
    indexer.ts            captures embeddings/thumbnails/EXIF while sorting
    exif.ts               capture date, camera, GPS and size from image metadata
    grouping.ts           day groups, year/camera filters and duplicate clusters
    duplicates.ts         exact-hash and near-duplicate grouping
    quantize.ts, thumbnail.ts  local embedding and thumbnail helpers + tests
  lib/app/
    controller.ts         auth/sync/labels/ZIP orchestration + tests
  lib/review/
    controller.ts         local review queue, save/rebuild/export + tests
    cluster.ts            cosine-similarity grouping of unresolved items (0.82) + tests
    store.ts, capture.ts, rebuild.ts, types.ts
  lib/categories/
    store.ts, hints.ts    local profiles/corrections and label-aligned hints + tests
    insights.ts, types.ts top confusions and local data shapes + tests
  lib/ui/                 UI kit on bits-ui + OKLCH tokens (see docs/ui-kit.md)
  lib/sorter/
    controller.ts         photo/ZIP orchestrator with injected dependencies + tests
  lib/components/
    SiteHeader.svelte     public top navigation
    AppHeader.svelte      app top navigation and account chip
    AuthForm.svelte       sign in/sign up form on /sign-in
    AccountPanel.svelte   signed-in controls: sync opt-in, sign out, delete
    CategoryManager.svelte, CategoriesField.svelte, SourcePicker.svelte,
    ProgressPanel.svelte, ArchiveResultCard.svelte, PhotoList.svelte,
    HistoryPanel.svelte, ReviewRow.svelte, ReviewCluster.svelte
  lib/sync/
    controller.ts         offline-first sync (IndexedDB → network) + tests
    client.ts, store.ts, merge.ts, types.ts
  lib/model/
    protocol.ts           message types between main thread and worker
    engine.ts             worker client, matching requests by id
    worker.ts             model loading, embeddings, softmax
    ranking.ts            pure result sorting/slicing + tests
  lib/archive/
    naming.ts             safe names, deduplication, report.csv + tests
    sort.ts               read ZIP → classify → new ZIP + tests
    duplicates.ts         per-run near/exact duplicate tracker + tests
    zip-loader.ts         lazy, cached zip.js module loader
tests/
  e2e/                    Playwright flows + visual regression
  fixtures/               ZIP/JPEG fixtures
```

## Deployment

A static build (`dist/`) works on its own: Cloudflare Pages, Vercel, or any CDN. The model is not hosted on these platforms (Cloudflare Pages has a 25 MiB per-file limit); it is downloaded from Hugging Face Hub and cached in the browser. If you need your own CDN, put the model files in R2/S3 and override `env.remoteHost` in the worker. Without the server, sync is unavailable, but sorting works fully.

## Server and sync

The server is a single Bun process: it serves `dist/` and handles `/api` (accounts, runs, settings). First build the frontend (`bun run build`), then set the environment variables:

| Variable             | Purpose                                              | Default                  |
| -------------------- | ---------------------------------------------------- | ------------------------ |
| `SYNC_MASTER_KEY`    | required, base64 of 32 random bytes                   | —                        |
| `BETTER_AUTH_SECRET` | required, secret for sessions                         | —                        |
| `SYNC_DB_PATH`       | path to the SQLite file                               | `sync.db`                |
| `PORT`               | HTTP server port                                      | `3001`                   |
| `BETTER_AUTH_URL`    | public URL (for better-auth cookies and links)        | `http://localhost:$PORT` |

```bash
bun run keygen   # prints a key: copy it into SYNC_MASTER_KEY
SYNC_MASTER_KEY=<key> BETTER_AUTH_SECRET=<secret> bun run start
```

Master key rotation: generate a new `SYNC_MASTER_KEY`, then
`OLD_SYNC_MASTER_KEY=<old> SYNC_MASTER_KEY=<new> bun run rewrap` — this re-encrypts users'
keys without data loss.

For development there is `bun run dev:server` (watch mode). Secrets are stored only in the
environment and are never committed; losing `SYNC_MASTER_KEY` means losing access to the
encrypted data.

On successful sign-in/sign-up the server also sets `photo-sorter-session=1`: a
readable, non-HttpOnly hint (`Path=/`, `SameSite=Lax`, 30 days, `Secure` when
`BETTER_AUTH_URL` is https). Sign-out and account deletion clear it. The SPA reads
only this hint from `document.cookie` to decide whether to ask
`/api/auth/get-session`; better-auth's HttpOnly cookie remains the actual
credential. Guests therefore produce zero `/api` requests, while returning users
are recognized after a reload even with sync off.

Privacy: "Photos never leave your device. File names and categories are stored encrypted on the server; the server operator has access to them. Sync is off until you turn it on yourself."

## Self-host

The same process can be run locally with the commands above, or in a container (the Dockerfile copies the ready `dist/` and `server/`):

```bash
bun run build
docker build -t photo-sorter-ai .
docker run -p 3001:3001 \
  -e SYNC_MASTER_KEY=<key> \
  -e BETTER_AUTH_SECRET=<secret> \
  -e BETTER_AUTH_URL=http://localhost:3001 \
  -e SYNC_DB_PATH=/app/data/sync.db \
  -v "$PWD/data:/app/data" \
  photo-sorter-ai
```

A backup is the `SYNC_DB_PATH` file plus a safely stored `SYNC_MASTER_KEY`; without the key the backup cannot be decrypted. Static files can also be served separately without the server — sync is then simply unavailable.

## Cloud

Use the same image/process: one Bun server serves the static files and `/api`, with a TLS proxy in front (Caddy, Nginx, Cloudflare Tunnel). Set `BETTER_AUTH_URL` to the public `https` address, put SQLite on a persistent volume, and configure backups together with the keys.
