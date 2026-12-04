# Brand Icon Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the leftover violet lightning-bolt favicon/PWA icons with one original brand mark shared by the browser tab, installed app and in-app header.

**Architecture:** A single source SVG defines the mark in a 64×64 viewBox. The colored version becomes `favicon.svg` and is rasterized into the existing PWA/Apple filenames with ImageMagick; a monochrome `currentColor` version lives in a UI-kit component. `Icon.svelte` special-cases only the `brand` name, so every existing call site and the decorative `aria-hidden` contract stay unchanged.

**Tech Stack:** SVG, ImageMagick (`magick`), Svelte 5 runes, Phosphor icons already in `phosphor-svelte@3.1.1`, Tailwind semantic tokens, Bun component tests, Playwright visual baselines.

**Spec:** `docs/superpowers/specs/2026-12-03-brand-icon-design.md`

## Global Constraints

- Bun only; exact dependency versions; do not add or change dependencies.
- Svelte 5 runes only; no `export let` or `$:`.
- No raw colors in components; the UI variant uses `currentColor` with evenodd cutouts.
- Icons are decorative: `aria-hidden="true"` and `focusable="false"`, no accessible-name changes.
- Existing asset filenames and their references in `src/app.html` and `vite.config.ts` stay untouched.
- No `.env*`, secrets, product behavior or unrelated dependency changes. No commits.
- `bun run validate` must pass; E2E visual baselines must be regenerated if the checks can run locally.

## Review Focus

1. **16 px legibility** — the mark must still read as cards + folder at favicon size; inspect a 16 px render in addition to 512 px.
2. **Dark and light header** — `currentColor` must pick up `text-ink` in both themes; inspect both, no hardcoded fill.
3. **Maskable safe zone** — the glyph stays within the central 80% of the 512 px canvas; no mark clipped by a circular mask.
4. **Existing call sites** — headers and `Icon.svelte.test.ts` keep using `name="brand"`; no changes needed in `SiteHeader.svelte` or `AppHeader.svelte`.
5. **Visual baselines** — the header glyph changes on `/` and `/app`, so stored E2E screenshots must be updated rather than left stale.

---

### Task 1: Draw the mark and regenerate assets

**Files:**
- Create: `public/brand-mark.svg`
- Modify: `public/favicon.svg`
- Modify: `public/pwa-192x192.png`, `public/pwa-512x512.png`, `public/pwa-maskable-512x512.png`, `public/apple-touch-icon.png`

**Interfaces:**
- Consumes: palette from `docs/superpowers/specs/2026-12-03-brand-icon-design.md`.
- Produces: `public/brand-mark.svg` (monochrome `currentColor` geometry, 64×64 viewBox) and a colored `public/favicon.svg` plus four PNGs with the filenames referenced by `src/app.html` and `vite.config.ts`.

- [ ] **Step 1: Create `public/brand-mark.svg`**

Draw two overlapping photo cards (front card with a sun-and-mountain cutout using `fill-rule="evenodd"`), an open folder beneath them and a four-point spark, all in a 64×64 viewBox. Use `currentColor` fills, no background rect, no gradients, no strokes thinner than 3 px at this scale.

- [ ] **Step 2: Create `public/favicon.svg`**

Embed the same geometry with fixed fills: rounded accent-brown square background (`#7a4a2b`), cream mark (`#fffdf8`), spark in the lighter accent (`#c79a6b`). Keep the glyph inside x/y 10–54.

- [ ] **Step 3: Rasterize the four PNG sizes**

Render the colored SVG with ImageMagick at 192, 512 and 180 px (Apple touch), writing the existing filenames in `public/`. For the maskable icon use the same full-bleed square with the glyph scaled into the central safe zone.

- [ ] **Step 4: Verify visually**

Render a 16 px preview and a 512 px preview with `magick` and inspect both with the image reader. Confirm the cards and folder are distinguishable at 16 px and the maskable version has no clipped elements.

### Task 2: Use the mark in the UI and validate

**Files:**
- Create: `src/lib/ui/BrandIcon.svelte`
- Modify: `src/lib/ui/Icon.svelte`
- Test: `src/lib/ui/Icon.svelte.test.ts`
- Modify: E2E snapshots under `tests/e2e/visual.spec.ts-snapshots/`

**Interfaces:**
- Consumes: geometry from `public/brand-mark.svg` (Task 1).
- Produces: `BrandIcon.svelte` with props `{ size?: number; class?: string }`, rendering a decorative `currentColor` SVG; `Icon.svelte` keeps its existing `name` union and routes `brand` to `BrandIcon`.

- [ ] **Step 1: Add a failing assertion for the brand glyph**

Add to `src/lib/ui/Icon.svelte.test.ts` a test that renders `<Icon name="brand" />` and asserts its root SVG has `viewBox="0 0 64 64"` and at least three `path` elements. Existing tests must stay untouched.

- [ ] **Step 2: Run the test and confirm it fails**

Run: `bun run test src/lib/ui/Icon.svelte.test.ts`
Expected: FAIL on the new viewBox/path-count assertion; the Phosphor aperture has a different viewBox.

- [ ] **Step 3: Implement `BrandIcon.svelte`**

Copy the Task 1 geometry into an inline SVG with `viewBox="0 0 64 64"`, `width`/`height` bound to `size` (default 18), `class` forwarded, `fill="currentColor"` and `aria-hidden="true" focusable="false"`. Use Svelte 5 runes.

- [ ] **Step 4: Route `brand` to the new component in `Icon.svelte`**

Keep the `IconName` union and Phosphor map exactly as they are; add an `{#if name === "brand"}` branch rendering `<BrandIcon>` with the same `size`/`class`, else the current Phosphor component. No changes to feature components.

- [ ] **Step 5: Run the component test**

Run: `bun run test src/lib/ui/Icon.svelte.test.ts`
Expected: PASS, including the existing decorative/class/different-path assertions.

- [ ] **Step 6: Run the required gate**

Run: `bun run validate`
Expected: PASS (format, lint, arch, typecheck, svelte-check, tests, build).

- [ ] **Step 7: Refresh visual baselines**

Run: `bun run test:e2e --update-snapshots`
Expected: PASS with updated screenshots for `/` and `/app` in dark desktop, light desktop and dark mobile. If the API env or browser is unavailable locally, report it instead of leaving stale baselines unnoticed.
