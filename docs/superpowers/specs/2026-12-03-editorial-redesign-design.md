# Editorial redesign — design (2026-12-03)

## Intent

The current UI reads as a generic tool: system font, violet accent, identical rounded cards, a
drawn wireframe in the landing hero and a wall of repeated full-width inputs on `/app`. The human
partner reviewed three static mockups and chose direction **C — Editorial minimal**. This design
keeps that direction but adapts it to a working tool: calmer type and paper surfaces, denser
controls, and a real product screenshot instead of a drawing.

## Goals

- Give the product a distinct, quiet editorial identity without losing tool usability.
- Fix the density problem on `/app`: one place per fact, compact category editing, source picker
  as the primary action.
- Replace the landing wireframe with a real screenshot of the app.
- Keep the local-first promise visible: no uploads, account optional, English labels.

## Non-goals

- Model, ZIP, sync, auth or IndexedDB behavior changes.
- Rewriting every component from scratch; this is a visual pass over existing structure.
- Glass, gradients, glows, violet, enormous section padding or scroll-driven animation.

## Constraints

- Tailwind v4 semantic tokens live in `src/app.css`; components use tokens, never raw hex.
- Svelte 5 runes only; English UI strings and English category labels.
- 8px spacing scale, 4px for tight gaps; desktop controls 32/40px, touch targets at least 44px.
- Visible focus states, keyboard order, reduced-motion support and dark mode must survive.
- Visual E2E baselines for `/app` and landing will need regeneration.
- Fonts self-hosted via exact dependencies: `@fontsource-variable/fraunces@5.3.0` (display) and
  `@fontsource-variable/ibm-plex-sans@5.3.0` (UI/body), both OFL-1.1. No CDN requests.

## Palette

| Role | Light | Dark |
|---|---|---|
| canvas | `#FAF7F0` | `#191816` |
| panel | `#FFFDF8` | `#23211E` |
| ink | `#20201D` | `#EDE9DF` |
| muted | `#6B6A63` | `#A9A49A` |
| line | `#E2DDD2` | `#3A3731` |
| accent | `#7A4A2B` | `#C79A6B` |
| danger | `#9B2C2C` | `#E08181` |

Accent is used only for the primary action, links and focus; it is not a decoration.

## Type

- Fraunces Variable for headings and the one large privacy statement; restrained weight, no
  all-caps eyebrow above every section.
- IBM Plex Sans Variable for controls, body copy, counts and file names; `tabular-nums` for
  numbers. One clear display/interface contrast, no third family.
- Headings use `text-wrap: balance`; body line length stays under 80 characters.

## Layout

- Landing: hero alone on the first screen with a real screenshot of `/app` (captured with
  Playwright into `static/`), one primary CTA, no large empty gap. "How it works" is an actual
  sequence, so numbering is allowed there; other sections are not numbered.
- `/app`: source picker is the first block; `CategoryManager` becomes compact inline rows
  (label + short hint on one line, examples count, subtle delete), Advanced textarea collapsed by
  default. Results appear as a contact-sheet grid of thumbnails rather than a bare list.
- `/review`: contact-sheet grid with inline category select; cluster summary as a thin bar.
- Equal left/right edges through one container; mobile is a single column with source first.
- Hairline rules separate sections; cards only where the content is genuinely a card.

## Calibration

The generic version of direction C is cream + high-contrast serif + terracotta + all-caps labels
and generous padding — exactly the AI-default cluster. This design keeps the warm paper and serif
that the human chose, but rejects the rest: controls stay in a neutral sans and compact, there are
no tracked-out uppercase eyebrows, the accent is a muted brown used only for action, and the
editorial space is concentrated in the landing privacy statement rather than spread over every
card. Dark mode keeps the same hierarchy instead of inverting to violet.

## Builder's calls

Exact component-by-component spacing values; whether to ship dark mode in the same pass
(recommended: yes, tokens make it cheap).
