# Quality and CI Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refresh the quality matrix, add E2E to CI, make font imports explicit, and prove prefetch is intent-only in E2E.

**Spec:** `docs/superpowers/specs/2026-12-16-quality-ci-design.md`

## Global Constraints

- Bun only; exact versions; no dependency upgrades, no secrets, no `.env` files.
- CI uses Bun 1.4.4 and `bun install --frozen-lockfile`.
- Playwright E2E stays single-worker with the existing webServer config.
- Variable Fontsource fonts use `wght.css` and `unicode-range`; no per-subset CSS exists.
- Guest flows make zero same-origin `/api` requests; Hugging Face model requests are allowed.
- `bun run validate`, `quality`, `spell`, `diff --check` must stay green.
- Git writes are blocked in opencode sessions: the human runs every commit step.

## Review Focus

- Matrix regenerated from fresh coverage + fresh full mutation, not cached incremental data.
- CI E2E job does not duplicate the fast quality job and uploads artifacts on failure.
- Computed font families unchanged after explicit `wght.css` imports.
- Hover test fails if prefetch starts on plain landing load; no stale listeners.
- Docs describe unicode-range honestly, with no invented byte savings.

---

### Task 1: Fresh matrix

**Files:**
- Update: `docs/quality/test-matrix.md`

- [ ] **Step 1: Start the long run**

Run in the background: `bun run test:coverage`, then `bun run test:mutation` (full, ~48 min).
Do not use `test:mutation:diff` — incremental results are cached and stale.

- [ ] **Step 2: Regenerate and verify**

When the mutation run finishes, run `bun run matrix`. Check the generated file mentions modules
added since 2026-12-02 (`src/lib/library/`, `src/lib/categories/prototypes.ts`,
`src/lib/model/label-embeddings.ts`) and that the `review/controller` score reflects the measured
88.27%, not 30.25%.

- [ ] **Step 3: Commit**

Human runs:
```bash
git add docs/quality/test-matrix.md
git commit -m "docs: regenerate quality matrix from fresh mutation run"
```

### Task 2: E2E in CI

**Files:**
- Modify: `.github/workflows/quality.yml`

- [ ] **Step 1: Add the job**

Add a separate `e2e` job: checkout, `oven-sh/setup-bun@v2` with 1.4.4, frozen install,
`bun x playwright install chromium`, `bun run test:e2e`. Add `actions/upload-artifact@v4` with
`playwright-report/` and `test-results/` on failure. Do not modify the `quality` job.

- [ ] **Step 2: Verify locally**

Parse the YAML and run `bun run test:e2e tests/e2e/archive.spec.ts` locally to confirm the command
and webServer work. Expected: no foreign-port issue, tests green.

- [ ] **Step 3: Commit**

Human runs:
```bash
git add .github/workflows/quality.yml
git commit -m "ci: run Playwright E2E on pushes and pull requests"
```

### Task 3: Explicit font imports

**Files:**
- Modify: `src/routes/+layout.svelte`, `README.md` or `AGENTS.md`

- [ ] **Step 1: Change imports**

Use `@fontsource-variable/fraunces/wght.css` and `@fontsource-variable/ibm-plex-sans/wght.css`.
No new dependencies, no CDN links.

- [ ] **Step 2: Verify and document**

Run `bun run validate`, then a Playwright check that computed `font-family` on `h1`/`body` still
resolves Fraunces/IBM Plex Sans and that no external font request occurs. Add one paragraph noting
that variable faces use `unicode-range` and the browser downloads only needed subsets.

- [ ] **Step 3: Commit**

Human runs:
```bash
git add src/routes/+layout.svelte README.md AGENTS.md
git commit -m "style: use explicit variable-font CSS entrypoints"
```

### Task 4: Intent-only prefetch test

**Files:**
- Modify: `tests/e2e/photo-flow.spec.ts`

- [ ] **Step 1: Write the failing assertions**

In the landing CTA test, track same-origin `/api` and `huggingface.co` requests separately.
Assert both are empty after `page.goto("/")`, then assert model requests appear after
`cta.hover()` or `focus`. Assert `/api` stays empty throughout. Fix the existing `warmPage`
request listener leak by removing it after the test that uses it.

- [ ] **Step 2: Run and gate**

Run `bun run test:e2e tests/e2e/photo-flow.spec.ts`, `bun run validate`, `bun run quality`,
`git diff --check`. Expected: green, and the new assertion fails against a build that prefetches on
plain load (verify by temporarily removing the handlers if practical).

- [ ] **Step 3: Commit**

Human runs:
```bash
git add tests/e2e/photo-flow.spec.ts
git commit -m "test: prove model prefetch happens only on user intent"
```
