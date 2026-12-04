# Model prefetch and readiness — design (2026-12-04)

## Intent

Sorting only starts after MobileCLIP (~145 MB) and the ONNX WASM runtime (~26.9 MB) are
downloaded and initialized. Today that happens on the first classify, so the user sees a long
"Loading model" bar after choosing a file. The goal is to start that work on clear user intent,
before the file is chosen, and to show whether the model is ready.

## Goals

- Start model download on explicit intent: hover/focus of the landing CTA, or after `/app` opens.
- Show a calm status: preparing percentage, then "Model ready — sorting starts immediately".
- Keep the current q8/WASM inference unchanged; no model swap, no WebGPU in this change.
- Preserve guest behavior: no `/api` requests and no photo uploads.

## Non-goals

- Automatic download on plain landing page load (bandwidth/privacy surprise).
- Changing inference speed, batch size, thresholds or the ZIP contract.
- A new settings UI for bandwidth control.

## Constraints

- Worker protocol is the only bridge to the model: add request/response shapes consistently in
  `src/lib/model/protocol.ts`; `worker.ts` remains the only module importing transformers.js.
- `engine.ts` stays the main-thread facade: add `prepare(): Promise<void>` alongside
  `classify`/`classifyBatch`.
- Existing progress events stay global (no `id`) as documented in AGENTS.md.
- Svelte 5 runes, English UI strings, semantic Tailwind tokens, 8px spacing.
- Tests for the new protocol/engine path; E2E guest flow must still make zero `/api` requests.

## Approach

1. Add `PrepareRequest = { type: "prepare"; id: string }` and
   `ReadyResponse = { type: "ready"; id: string }` to `protocol.ts`; extend both unions.
2. In `worker.ts`, handle `prepare` by `await load()` and posting `ready`; reuse the existing
   `error` response on failure. The model cache inside the worker is already idempotent.
3. In `engine.ts`, add `prepare(): Promise<void>` with the same id-based pending map as classify.
4. In `app/controller.ts`, expose `prepareModel(): Promise<void>` delegating to `engine.prepare()`;
   add it to the `AppController` type in `app/types.ts`.
5. In `sorter/controller.ts`, add `modelReady: boolean` and `preparingModel: boolean` to the
   snapshot. The existing progress sink already receives download progress; mark readiness when
   `prepareModel()` resolves (or when the first classify succeeds).
6. Trigger prefetch on `pointerenter`/`focus` of the landing "Try without account" link and on
   `/app` mount via `requestIdleCallback` (fallback to `setTimeout(0)`). Guard with a single flag so
   multiple triggers do not start parallel downloads.
7. Replace the empty-state line "the model downloads ~145 MB on first run" with the readiness
   state: a thin progress caption while preparing, then "Model ready — sorting starts immediately".

## Review Focus

- Slow or flaky network: prepare failure must not break later classification — worker `load()`
  already clears its failed promise, so a later classify retries.
- Multiple triggers (hover then click, or hover then `/app`) must not create duplicate downloads.
- Guest E2E must still see zero `/api` requests; Hugging Face requests are allowed.
- Reduced motion and dark mode must not be affected by the new status line.
- On browsers without `requestIdleCallback`, prefetch still happens.

## Builder's calls

Exact status wording and whether to prefetch on `/app` idle immediately or only after first focus
(recommended: idle immediately on `/app`, intent-only on landing).
