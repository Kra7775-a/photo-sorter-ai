# Quality and CI hardening — design (2026-12-16)

## Intent

After a long feature sprint, the quality signals are stale or incomplete: `test-matrix.md` predates
the library/prototype modules, E2E never runs in CI, font bundle claims were never verified, and the
prefetch hover test does not prove that prefetch is intent-only.

## Goals

- Regenerate the test matrix from fresh coverage + full mutation data.
- Run Playwright E2E in CI with the same config and 1 worker used locally.
- Make variable-font imports explicit and document how subset downloads actually work.
- Prove in E2E that a plain landing load makes no Hugging Face model requests and hover does.

## Non-goals

- No product behavior or UI changes.
- No new lint/test framework, no dependency version changes.
- No secrets in CI; the existing test-only env placeholders in `playwright.config.ts` stay as-is.

## Constraints

- `bun run matrix` reads `coverage/lcov.info` and `reports/mutation/mutation.json`; both must be
  fresh. Full mutation takes ~48 minutes and must run in the background.
- `bun run test:e2e` uses webServer `bun run dev:all`, 1 worker, and Playwright Chromium; CI needs
  `bun x playwright install chromium` once.
- Fontsource variable packages expose `wght.css`, not per-subset CSS. Fontsource docs state that
  variable faces use `unicode-range`, so the browser downloads only the subsets it needs; the nine
  emitted `.woff2` files are not nine network downloads.
- Hugging Face requests are same-origin-external; guest `/api` requests must remain zero.

## Work items

1. **Matrix**: run `bun run test:coverage`, `bun run test:mutation` (full), then `bun run matrix`;
   commit the regenerated `docs/quality/test-matrix.md`.
2. **CI**: add an `e2e` job to `.github/workflows/quality.yml` (checkout, Bun 1.4.4, frozen install,
   Playwright Chromium install, `bun run test:e2e`). Upload `playwright-report/` and
   `test-results/` on failure. Keep it independent of the fast `quality` job.
3. **Fonts**: change the two layout imports to `@fontsource-variable/fraunces/wght.css` and
   `@fontsource-variable/ibm-plex-sans/wght.css`; verify the built CSS still resolves both families
   and that no external font request appears. Document the `unicode-range` behavior in README or
   AGENTS instead of claiming a byte saving from "latin-only".
4. **Hover E2E**: in `tests/e2e/photo-flow.spec.ts`, track same-origin `/api` requests and
   `huggingface.co` requests separately; assert zero of both after plain `/` load, then assert
   model requests appear only after `cta.hover()`/`focus`. Remove the stale request listener from
   `warmPage` after use.

## Review Focus

- Matrix numbers are reproducible from fresh artifacts and mention the new modules.
- CI E2E job cannot hang on a foreign port; webServer config handles :3000 itself.
- Font family names in computed styles remain `"Fraunces Variable"` / `"IBM Plex Sans Variable"`.
- No guest `/api` requests; hover test fails if prefetch fires on page load.
- `bun run validate`, `quality`, `spell`, `diff --check` green.

## Builder's calls

Whether to run the full mutation locally or in a background task (recommended: background, ~48 min)
and the exact failure-artifact action version (recommended: `actions/upload-artifact@v4`).
