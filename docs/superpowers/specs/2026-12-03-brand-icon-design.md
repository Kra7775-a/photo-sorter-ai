# Brand icon design (2026-12-03)

Status: approved

## Intent

The committed `public/favicon.svg` and PWA icons are a violet lightning-bolt glyph left over from
a different visual identity. They clash with the editorial palette in `src/app.css`, and the in-app
`brand` icon is a Phosphor aperture — so the browser tab and the app header show different marks.
Replace them with one original SVG mark that reads as "photos sorted into folders".

## Goals

- One recognizable mark used for the favicon, PWA icons and the header brand icon.
- Readable at 16 px: large, few shapes, no hairline strokes or gradients.
- Colors from the existing tokens only: canvas `#faf7f0`, panel `#fffdf8`, accent `#7a4a2b` /
  `#c79a6b` in dark mode, ink `#20201d`.
- Keep PWA installability: regenerated 192/512, maskable 512 and apple-touch icons.

## Non-goals

- No changes to app behavior, routes, layout or other UI icons.
- No new dependencies; no stock icon set or downloaded artwork.
- No `.env*`, secrets or unrelated dependency changes; no commits.

## Constraints

- The UI variant must inherit `currentColor` and stay decorative (`aria-hidden="true"`,
  `focusable="false"`) like the other UI-kit icons.
- `public/` is served as-is; the favicon is referenced from `src/app.html`, PWA icons from
  `vite.config.ts`. Existing filenames stay so no config changes are needed.
- E2E visual baselines include the header, so they will need regeneration after the brand swap.

## Approaches

1. Keep the violet bolt and only change the UI brand icon. Smallest diff, but the tab still
   contradicts the app and nothing is really fixed.
2. Hand-drawn original SVG (chosen). Full control over the silhouette, palette and 16 px legibility;
   one source renders both the colored favicon/PWA icons and the monochrome UI mark.
3. Take a stock icon from the internet. Faster, but generic and brings licensing/attribution
   questions for an asset shipped in every browser tab.

## Design

- **Mark**: two overlapping photo cards (one with a sun-and-mountain cutout) dropping into an open
  folder, plus a four-point spark for the AI part. Built from solid shapes in a 64×64 viewBox.
- **Favicon/PWA**: full-bleed accent-brown rounded square, mark in cream, spark in the lighter dark
  accent. Mark stays inside the central safe zone so the same artwork works for the maskable icon.
- **UI**: the same geometry without the square background, filled with `currentColor` and cutouts
  punched with `fill-rule="evenodd"` so it works in both themes.
- **Files**: new source `public/brand-mark.svg`; rewritten `public/favicon.svg`; regenerated
  `public/pwa-192x192.png`, `public/pwa-512x512.png`, `public/pwa-maskable-512x512.png`,
  `public/apple-touch-icon.png`; new `src/lib/ui/BrandIcon.svelte`; `Icon.svelte` special-cases
  `brand` so all existing call sites keep working; `Icon.svelte.test.ts` covers the new variant.
