# Landing Content Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add three truthful content sections and a second real screenshot to the landing page, staying inside the approved editorial system.

**Architecture:** All page copy and markup live in `LandingPage.svelte`; the only new asset is `static/review-preview.png`, captured from the redesigned `/review`. No new components, dependencies or routes.

**Tech Stack:** Svelte 5, Tailwind v4 semantic tokens, Playwright screenshot capture.

**Spec:** `docs/superpowers/specs/2026-12-03-landing-content-design.md`

## Global Constraints

- Keep the approved editorial palette, Fraunces headings, IBM Plex Sans body/UI; no third font
  family, no `font-mono` for the CSV/tree sample.
- No Magic UI / Aceternity dependencies, no React, no Framer Motion, no gradients/glows/blur/3D.
- No invented testimonials, customers, pricing or metrics. Facts come from the ZIP contract,
  review workflow and PWA behavior already implemented.
- No caption under either screenshot; at most one CTA per new section.
- One section per screen at 1440x900, equal container edges, 8px spacing scale, 44px touch targets.
- English sentence-case copy, active voice, no all-caps eyebrows or numbered markers outside the
  existing "How it works" sequence.
- `static/app-preview.png` and its `width/height` stay untouched.
- Git writes are blocked in opencode sessions: the human runs every commit step.

## Review Focus

- The CSV header shown on the page must match `buildReportCsv` exactly — Task 1 assertion.
- The `/review` screenshot must be a real capture of the redesigned app, not an old asset — Task 2.
- FAQ answers must match implemented behavior (English labels, first-run download, skipped files,
  optional account) — Task 1.
- Adding sections must not break the 1440/390 visual baselines or the guest E2E flow — Task 2.
- FAQ uses native `<details>`, so keyboard access and focus ring must remain visible — Task 1.

---

### Task 1: Copy and sections

**Files:**
- Modify: `src/lib/pages/LandingPage.svelte`

**Interfaces:**
- Consumes: existing editorial tokens and `static/app-preview.png`.
- Produces: three new sections after "How it works", privacy statement remains last.

- [ ] **Step 1: Add "Inside a sorted ZIP"**

Render a bordered block with a real folder tree (`people/`, `review/`, `report.csv`) and the exact
header `source,archived_name,category,score,margin,candidate,runner_up,status,error` in the UI font.
Beside it, three hairline-separated facts: category folders, duplicate suffix ` (2)`, skipped
HEIC/TIFF and decode errors listed in the report. No caption, no numbered markers.

- [ ] **Step 2: Add "Review instead of guessing"**

Add an `<img src="/review-preview.png" alt="The review queue with a suggested category and a category picker">`
placeholder with `width`/`height` to be filled after Task 2 capture. Prose: uncertain photos are
grouped by similarity, a category can be applied to a whole cluster, Save & rebuild rewrites the
ZIP without re-running the model. No caption under the image.

- [ ] **Step 3: Add "Works without a server" and FAQ**

Three quiet facts: Web Worker inference, photos never uploaded, opt-in metadata-only sync. Then a
native `<details>` FAQ with four questions: why labels must be English, what the first run
downloads (~145 MB model), which files are skipped (HEIC/TIFF and undecodable), and whether an
account is required. Keep `focus-visible:ring-2 focus-visible:ring-focus` on summaries.

- [ ] **Step 4: Verify facts and gates**

Assert with a script that the CSV header on the page equals the string used by `buildReportCsv`;
run `bun run format`, `bun run validate`, `bun run spell`. Expected: all green.

- [ ] **Step 5: Commit**

Human runs:
```bash
git add src/lib/pages/LandingPage.svelte
git commit -m "content: explain the sorted ZIP and review flow on the landing page"
```

### Task 2: Real review screenshot and baselines

**Files:**
- Create: `static/review-preview.png` (generated)
- Modify: `src/lib/pages/LandingPage.svelte` (`width`/`height` of the review image)
- Update: `tests/e2e/visual.spec.ts-snapshots/*.png`

**Interfaces:**
- Consumes: Task 1 placeholder and the redesigned `/review` page.
- Produces: a second real product screenshot and fresh visual baselines.

- [ ] **Step 1: Seed one unresolved review item**

Use Playwright: open `/app`, seed IndexedDB `photo-sorter-sync` v3 with one unresolved item
(run id, source name, candidate, small image blob) using the same shape as `tests/e2e/review.spec.ts`,
then navigate to `/review`. Do not upload or upload-sort anything.

- [ ] **Step 2: Capture the screenshot**

At 1440x900, light scheme, capture the `main` element to `static/review-preview.png`. Read the
actual dimensions and set the image `width`/`height` in `LandingPage.svelte` to prevent CLS.

- [ ] **Step 3: Regenerate visual baselines**

Run: `bun run test:e2e tests/e2e/visual.spec.ts --update-snapshots`
Expected: 12 passed; landing baselines now include the new sections.

- [ ] **Step 4: Full gate**

Run: `bun run test:e2e`, `bun run validate`, `bun run quality`, `git diff --check`
Expected: 36 passed / 4 skipped, all other checks green.

- [ ] **Step 5: Commit**

Human runs:
```bash
git add -A
git commit -m "content: capture the review queue for the landing page"
```
Check `git status -sb` first.
