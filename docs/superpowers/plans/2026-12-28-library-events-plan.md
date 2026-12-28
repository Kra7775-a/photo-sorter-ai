# Library Events Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Group local library photos into deterministic events by EXIF time gap and GPS distance, and let `/library` browse them under existing year/camera/people/search filters.

**Architecture:** A pure `src/lib/library/events.ts` computes events from `IndexedPhoto[]` with no new dependencies, no IndexedDB changes and no model calls. `LibraryPage.svelte` derives events from the already filtered `visible` array and switches between Days, Events and Duplicates views; named people are matched to event members with the existing pure `photoIdOf` helper.

**Tech Stack:** SvelteKit 3 / Svelte 5 runes, TypeScript 6, Tailwind v4 semantic tokens, Bun test, Playwright E2E.

**Spec:** `docs/superpowers/specs/2026-12-28-library-events-design.md`

## Global Constraints

- Bun only; `bunfig.toml` sets `exact = true` — never change dependency versions or add dependencies.
- No `.env` files, no secrets, no server or `/api` requests from guest mode.
- Svelte 5 runes only (`$state`, `$derived`); English code, comments and UI strings.
- Use semantic tokens from `src/app.css` (`text-ink`, `bg-panel`, `border-line`, …), never raw colors.
- Thresholds are exact: `EVENT_GAP_MS = 6 * 60 * 60 * 1000`, `EVENT_DISTANCE_KM = 5`.
- IndexedDB stays at version 6 (`src/lib/db.ts` untouched); no new stores or migrations.
- `bun run validate` is the required gate (`format:check → lint → arch:check → typecheck → check → test → build`).
- Do not run `git add/commit/push`; the user reviews the diff and commits manually.

## Review Focus

| Input / failure mode | Expected behavior | Pinned by |
| --- | --- | --- |
| New Year's Eve spanning midnight (Dec 31 23:00 → Jan 1 02:00) | One event labeled `Dec 31 – Jan 1, 2023` | Task 1 test "keeps a midnight-crossing celebration in one event"; Task 2 E2E |
| Boundary gap: 5 h 59 min vs exactly 6 h | First stays one event, second splits | Task 1 test "splits at the 6-hour gap boundary" |
| Two GPS points > 5 km apart inside 6 hours | Splits into two events; missing GPS on one side never splits by distance | Task 1 test "splits on GPS distance over 5 km" |
| Year / camera / people filters combined with Events | Filters narrow events without splitting one evening; opening a card shows only its photos | Task 2 E2E |
| Undated records and invalid timestamps | Excluded from events; no `NaN` key or label; existing `Undated` day group unaffected | Task 1 test "ignores undated and invalid timestamps" |

---

### Task 1: Pure event grouping

**Files:**
- Create: `src/lib/library/events.ts`
- Test: `src/lib/library/events.test.ts`

**Interfaces:**
- Consumes: `IndexedPhoto` from `src/lib/library/types.ts`.
- Produces:
  - `EVENT_GAP_MS: 6 * 60 * 60 * 1000`, `EVENT_DISTANCE_KM: 5`
  - `export type LibraryEvent = { key: string; label: string; start: number; end: number; photos: IndexedPhoto[] }`
  - `export function eventLabel(start: number, end: number): string`
  - `export function groupByEvent(records: readonly IndexedPhoto[]): LibraryEvent[]`

- [ ] **Step 1: Write failing tests in `src/lib/library/events.test.ts`**

Cover, with a `photo(id, takenAt, gps?)` fixture built from `IndexedPhoto`:
- "keeps a midnight-crossing celebration in one event": Dec 31 2023 23:00, Dec 31 23:40, Jan 1 2024 01:30 → 1 event, label `Dec 31, 2023 – Jan 1, 2024`, `photos` in input order.
- "splits at the 6-hour gap boundary": two photos 5 h 59 min apart stay one event; another pair exactly 6 h apart produces two events.
- "splits on GPS distance over 5 km": two photos 1 h apart at (55.7558, 37.6173) and (55.7960, 37.6173) (~4.5 km) stay one event; a third at (55.8500, 37.6173) (> 5 km from the previous GPS photo) starts a new event; a photo without `gps` between two nearby GPS photos does not split.
- "ignores undated and invalid timestamps": photos with `takenAt === undefined` or `Number.NaN` are excluded; dated ones still group; empty input returns `[]`; one dated photo yields label `December 31, 2023`.
- "orders events newest first with deterministic keys and stable ties": events sorted by `start` descending; same `takenAt` broken by `id`; `key` derived from the first photo id so it is unique and stable.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun run test src/lib/library/events.test.ts`
Expected: FAIL — cannot find module `./events`.

- [ ] **Step 3: Implement `src/lib/library/events.ts`**

- Filter out records whose `takenAt` is not finite; sort a copy by `takenAt` descending? No — sort ascending by `takenAt`, ties by `id`, then reverse the resulting event list so newest events come first while photos inside each event keep chronological order.
- Start a new event when `photo.takenAt - previous.takenAt >= EVENT_GAP_MS`, or when both the current photo and the most recent GPS-bearing photo in the current event exist and haversine distance `> EVENT_DISTANCE_KM` (Earth radius 6371 km).
- `eventLabel(start, end)` uses local time (`new Date(ms)`): same `getFullYear`/`getMonth`/`getDate` → `Month D, YYYY` (full month name); different calendar days in the same year → `Mon D – Mon D, YYYY`; different years → `Mon D, YYYY – Mon D, YYYY` (short month names).
- `key = \`event-${event.photos[0].id}\``.

- [ ] **Step 4: Run tests and gate checks**

Run: `bun run format && bun run test src/lib/library/events.test.ts && bun run typecheck && bun run lint`
Expected: PASS, no type or lint errors.

---

### Task 2: `/library` Events view and E2E

**Files:**
- Modify: `src/lib/faces/filter.ts` (export `photoIdOf`), `src/lib/faces/filter.test.ts` (direct assertions for exported helper)
- Modify: `src/lib/pages/LibraryPage.svelte`
- Modify: `.dependency-cruiser.cjs` (`pages-scope` `pathNot`: add `library/events[.]ts`)
- Test: `tests/e2e/library.spec.ts`

**Interfaces:**
- Consumes: `groupByEvent`, `LibraryEvent` from Task 1; `photoIdOf` from `src/lib/faces/filter.ts`; `peopleView.named` (`PersonRecord[]` with optional `members`) and `peopleView.preview` already on `LibraryPage`.
- Produces: an **Events** toggle button (`aria-pressed`), event cards with label, photo count and named people, an "Open event" action narrowing the grid to `event.photos`, and an "All events" action returning to the card list.

- [ ] **Step 1: Export `photoIdOf` and test it**

In `src/lib/faces/filter.ts`, change `function photoIdOf` to `export function photoIdOf`. Add assertions to `src/lib/faces/filter.test.ts` for `p1#0 → p1`, `a#b#2 → a#b`, `plain → plain`. Run `bun run test src/lib/faces/filter.test.ts` to confirm PASS.

- [ ] **Step 2: Write the failing E2E test in `tests/e2e/library.spec.ts`**

Extend `SeedPhoto` with `gps?: { latitude: number; longitude: number }` and pass it into the IndexedDB record when present. Add a test `test.describe("library events view")` that:
- calls `watchApi(page)`, opens `/library`, waits for the empty state, seeds:
  - `eve1`, `eve2` at Dec 31 2023 23:00 and 23:40 (local time),
  - `ny1` at Jan 1 2024 01:30,
  - `later` 8 hours after `ny1`,
  - `undated` without `takenAt`,
- reloads, clicks `page.getByRole("button", { name: "Events" })`, asserts `aria-pressed="true"` and `Duplicates` `aria-pressed="false"`,
- asserts one event heading `Dec 31, 2023 – Jan 1, 2024` and `3 photos` in that card, and that `later` and `undated` are not part of it,
- clicks `Open event` in that card and asserts only 3 photo cards render, then clicks `All events` to return to the card list,
- selects `Year` = `2023` and asserts the midnight-crossing card narrows to `December 31, 2023` with `2 photos` (the Jan 1 photo is filtered out), then selects `Year` = `2024` and asserts `January 1, 2024` with `1 photo`, then resets Year to `all`,
- toggles `Events` off and asserts the old day headings (`December 31, 2023`, `January 1, 2024`) are back,
- asserts `apiRequests` is empty.

- [ ] **Step 3: Run E2E to verify it fails**

Run: `bun run test:e2e tests/e2e/library.spec.ts --project=chromium-desktop`
Expected: FAIL — no `Events` button.

- [ ] **Step 4: Implement the Events view in `src/lib/pages/LibraryPage.svelte` and allow the import in `.dependency-cruiser.cjs`**

Add `viewMode = $state<"days" | "events">("days")`, `selectedEvent = $state<string | null>(null)`, `events = $derived(groupByEvent(visible))`, and `eventPeople(event)` using `photoIdOf` over `event.photos` and `peopleView.named`. Add the **Events** toggle next to **Duplicates** / **People**: clicking it switches `viewMode` between `"events"` and `"days"`; entering `"events"` clears `duplicatesOnly` and `selectedEvent`; clicking **Duplicates** sets `viewMode = "days"`. When `viewMode === "events"` and `selectedEvent === null`, render event cards (label heading, count, named people, preview of the first thumbnail when available, `Open event` button) instead of the day groups; when `selectedEvent` is set, render that event's `photos` with `photoCard` and an `All events` button. Reset `selectedEvent` to `null` when it is no longer in `events` (filter change). Keep the existing empty states, `Duplicates` branch and object-URL cache intact.

- [ ] **Step 5: Verify E2E and full gate**

Run: `bun run format && bun run validate && bun run test:e2e tests/e2e/library.spec.ts`
Expected: PASS — E2E green on both desktop and mobile projects; `validate` green.

---

### Task 3: Documentation

**Files:**
- Modify: `README.md` (Local library section)
- Modify: `AGENTS.md` (Architecture section)

- [ ] **Step 1: Document Events**

Add one short paragraph to `README.md` under `### Local library`: Events view, 6-hour gap and 5 km GPS split, midnight crossing stays one event, undated photos excluded, named people shown on cards, filters narrow events, all local with no schema change. Add one bullet to `AGENTS.md` Architecture: `src/lib/library/events.ts` owns the pure time/GPS grouping consumed by `LibraryPage`.

- [ ] **Step 2: Verify documentation checks**

Run: `bun run format:check && bun run spell && bun run docs:lint && git diff --check`
Expected: PASS, 0 issues. Refresh `docs/quality/test-matrix.md` with `bun run test:coverage && bun run test:mutation:diff && bun run matrix` if a mutation run is due; do not run a full `--force` mutation for this change.

---

## Execution Handoff

Show the accumulated diff to the user for manual commit after each task; do not create commits.
