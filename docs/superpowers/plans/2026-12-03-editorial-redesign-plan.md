# Editorial Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the violet/system-font default UI with the approved editorial identity: warm paper and graphite, Fraunces + IBM Plex Sans, compact tool layout and a real product screenshot in the landing hero.

**Architecture:** Tokens and typography live in `src/app.css` and the root layout. The UI kit consumes only semantic tokens. Page-level work is limited to the four screens that carry the identity: landing, `/app`, `/review` and the shared headers. The screenshot asset is generated from the finished `/app` with Playwright.

**Tech Stack:** SvelteKit 3 / Svelte 5 runes, Tailwind v4 via `@tailwindcss/vite`, Fontsource variable fonts, Playwright, Bun tests.

**Spec:** `docs/superpowers/specs/2026-12-03-editorial-redesign-design.md`

## Global Constraints

- Palette exactly as in the spec: light canvas `#FAF7F0`, panel `#FFFDF8`, ink `#20201D`, muted
  `#6B6A63`, line `#E2DDD2`, accent `#7A4A2B`, danger `#9B2C2C`; dark equivalents `#191816`,
  `#23211E`, `#EDE9DF`, `#A9A49A`, `#3A3731`, `#C79A6B`, `#E08181`.
- Fonts: `@fontsource-variable/fraunces@5.3.0` and `@fontsource-variable/ibm-plex-sans@5.3.0`,
  exact versions, self-hosted, no CDN.
- Components use semantic tokens only; no raw hex or color utilities in `.svelte` files.
- 8px spacing scale, 4px tight gaps; desktop controls 32/40px, touch targets at least 44px.
- Keep visible focus rings, keyboard order, `prefers-reduced-motion`, dark mode and English UI.
- No glass, gradients, glows, violet, all-caps eyebrows or scroll-driven motion.
- No model, ZIP, sync, auth or IndexedDB behavior changes.
- Git writes are blocked in opencode sessions: the human runs every commit step.

## Review Focus

- Long file names and labels must not break the compact rows — `/app` E2E and browser check.
- The Advanced label editor becoming collapsed breaks selectors that expect it visible — Task 3
  updates those selectors deliberately.
- The landing screenshot must be a real capture of the redesigned `/app`, not the old wireframe —
  Task 4 captures it after Task 3.
- Touch targets and focus rings must survive the density pass at 390px — Task 4 visual check.
- Visual baselines change on four screens; they must be regenerated, not ignored — Task 4.

---

### Task 1: Tokens and typography

**Files:**
- Modify: `package.json`, `bun.lock`, `src/app.css`, `src/routes/+layout.svelte`

**Interfaces:**
- Produces: semantic tokens `canvas/panel/ink/ink-muted/line/accent/accent-strong/accent-soft/
  accent-line/on-accent/focus/danger/danger-soft` in light and dark; font families `font-display`
  (Fraunces) and `font-sans` (IBM Plex Sans).

- [ ] **Step 1: Add the exact font dependencies**

Run: `bun add --exact @fontsource-variable/fraunces@5.3.0 @fontsource-variable/ibm-plex-sans@5.3.0`
Expected: both pinned in `package.json`, `bun.lock` updated, no other version changes.

- [ ] **Step 2: Import the fonts in the root layout**

Add the two package CSS imports to `src/routes/+layout.svelte`; no `<link>` to external hosts.

- [ ] **Step 3: Replace the token palette and font stacks in `src/app.css`**

Use the spec's light and dark values, `--font-display` and `--font-sans`, and keep the existing
reduced-motion and `.hero-enter` rules. Do not add gradients, shadows or glass.

- [ ] **Step 4: Verify rendering**

Run `bun run validate` and a Playwright check that computed `font-family` on `h1` contains
`Fraunces` and on `body` contains `IBM Plex Sans`, in both light and dark schemes.
Expected: gate green, both fonts loaded locally.

- [ ] **Step 5: Commit**

Human runs:
```bash
git add package.json bun.lock src/app.css src/routes/+layout.svelte
git commit -m "style: introduce editorial palette and self-hosted fonts"
```

### Task 2: UI kit density pass

**Files:**
- Modify: `src/lib/ui/Button.svelte`, `Card.svelte`, `Badge.svelte`, `TextField.svelte`,
  `Textarea.svelte`, `Switch.svelte`, `Tabs.svelte`, `Dialog.svelte`, `Alert.svelte`,
  `Icon.svelte`, `ProgressPanel.svelte` if needed

**Interfaces:**
- Consumes: tokens from Task 1.
- Produces: same public component props and variant names, changed visual classes only.

- [ ] **Step 1: Normalize controls**

Set sizes on the 8px scale (sm 32px, md 40px, touch targets 44px at coarse pointer), reduce card
padding from the current generous values to 12/16/24px, replace violet utilities with `accent`
tokens, keep hover/active/focus states. Do not rename variants.

- [ ] **Step 2: Run component and unit tests**

Run: `bun run test`
Expected: 0 failures; no test edits needed for visual-only changes.

- [ ] **Step 3: Commit**

Human runs:
```bash
git add src/lib/ui
git commit -m "style: tighten UI kit spacing and states"
```

### Task 3: `/app` compact workspace

**Files:**
- Modify: `src/lib/pages/AppPage.svelte`, `src/lib/components/CategoryManager.svelte`,
  `SourcePicker.svelte`, `PhotoList.svelte`, `ArchiveResultCard.svelte`, `CategoryInsights` markup
  in `AppPage.svelte`; modify `tests/e2e/archive.spec.ts` and `tests/e2e/preset.spec.ts` selectors.

**Interfaces:**
- Consumes: UI kit from Task 2.
- Produces: source picker first, compact category rows, collapsed Advanced editor, contact-sheet
  result grid.

- [ ] **Step 1: Restructure `AppPage.svelte`**

Put `SourcePicker` before `CategoryManager`, keep the history panel last, and give the result grid
the main column. Equal left/right edges through the existing container.

- [ ] **Step 2: Compact `CategoryManager.svelte`**

One row per label: short label input, hint input beside it, example count and a subtle delete.
Set the Advanced `<details>` to closed. Keep all aria-labels and the preset confirmation dialog.

- [ ] **Step 3: Update E2E selectors for the collapsed editor**

`tests/e2e/archive.spec.ts` currently expects the `/Categories/` textbox to be visible; assert the
collapsed summary first, then open Advanced and assert the value. Keep the preset E2E assertions
from `tests/e2e/preset.spec.ts` intact where possible.

- [ ] **Step 4: Run focused E2E**

Run: `bun run test:e2e tests/e2e/archive.spec.ts tests/e2e/preset.spec.ts`
Expected: 0 failures, no `/api` requests in the guest flows.

- [ ] **Step 5: Commit**

Human runs:
```bash
git add -A
git commit -m "style: compact the sorter workspace"
```

### Task 4: Landing, review, real screenshot and baselines

**Files:**
- Modify: `src/lib/pages/LandingPage.svelte`, `AboutPage.svelte`, `HelpPage.svelte`,
  `PrivacyPage.svelte`, `NotFoundPage.svelte`, `src/lib/pages/ReviewPage.svelte`,
  `src/lib/components/ReviewRow.svelte`, `ReviewCluster.svelte`
- Create: `static/app-preview.png` (generated capture)
- Update: `tests/e2e/visual.spec.ts-snapshots/*.png`

**Interfaces:**
- Consumes: finished `/app` from Task 3.
- Produces: editorial landing with a real app screenshot, review contact sheet, fresh baselines.

- [ ] **Step 1: Redesign the landing hero**

Replace the drawn `role="img"` wireframe with `<img src="/app-preview.png" alt="The sorter showing categories and sorted photos">`; one CTA, no large empty gap, no caption under the image.
Keep the "How it works" sequence and the privacy statement, but restyle with Fraunces and hairline rules.

- [ ] **Step 2: Restyle the static pages and `/review`**

Use the same type scale, equal edges and compact rows; review items become a contact-sheet grid
with inline category select. Keep behavior, aria labels and cluster switch unchanged.

- [ ] **Step 3: Capture the real screenshot**

Run a Playwright script: open `/app` at 1440x900, apply the preset, capture the main workspace to
`static/app-preview.png`. Re-run after any later `/app` visual change.

- [ ] **Step 4: Regenerate visual baselines and full gate**

Run: `bun run test:e2e tests/e2e/visual.spec.ts --update-snapshots`, then
`bun run test:e2e`, `bun run validate`, `bun run quality`, `git diff --check`.
Expected: all green, default route renders with the new palette and fonts.

- [ ] **Step 5: Commit**

Human runs:
```bash
git add -A
git commit -m "style: editorial landing, review grid and visual baselines"
```
Check `git status -sb` first.
