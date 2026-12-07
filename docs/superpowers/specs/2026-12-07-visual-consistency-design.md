# Visual consistency pass — design (2026-12-07)

## Intent

The editorial redesign covered the main pages but left the two headers, `/sign-in` and a few
components on older classes: 36px controls (`h-9`), `rounded-lg`, 20px gaps and 6/2/10px padding.
This pass brings those remnants onto the same 8px scale and radius system.

## Goals

- One button height scale: 32/40px desktop, 44px coarse-pointer touch target.
- One radius for controls and containers: `rounded-md` (small marks `rounded`).
- Spacing values only from 4/8/16/24/32/48px.
- No behavior, copy, route or accessibility changes.

## Non-goals

- No palette or type changes; no new components or dependencies.
- No restructuring of headers or sign-in flow.
- No model/ZIP/review/sync work.

## Exact changes

| File | Change |
|---|---|
| `src/lib/components/AppHeader.svelte` | guest link `h-9` → `h-10`, `rounded-full` → `rounded-md`; brand link `rounded-lg` → `rounded-md` |
| `src/lib/components/SiteHeader.svelte` | CTA `h-9` → `h-10`, `rounded-lg` → `rounded-md`; brand link `rounded-lg` → `rounded-md` |
| `src/lib/pages/SignInPage.svelte` | note block `rounded-lg` → `rounded-md` |
| `src/lib/pages/HelpPage.svelte` | code chip `py-0.5` → `py-1` |
| `src/lib/pages/AppPage.svelte` | insight badge `px-1.5 py-0.5` → `px-2 py-1` |
| `src/lib/pages/LandingPage.svelte` | `gap-5` → `gap-6` where it separates sections/columns |
| `src/lib/pages/PrivacyPage.svelte` | hero `gap-5` → `gap-6` |
| `src/lib/ui/Badge.svelte` | md padding `px-2.5` → `px-2` |
| `src/lib/components/HistoryPanel.svelte`, `AccountPanel.svelte` | `rounded-lg` → `rounded-md` |

Keep focus rings, hover states, aria labels and text unchanged.

## Verification

- `rg` for the old classes in `src/lib` shows no `h-9`, `rounded-lg`, `gap-5`, `px-2.5` or `py-0.5`
  outside vendored skills (which are excluded).
- `bun run validate`, `bun run quality`, `bun run spell`, `git diff --check`.
- `bun run test:e2e tests/e2e/visual.spec.ts --update-snapshots` if the visual baselines legitimately
  change, then full `bun run test:e2e`.
