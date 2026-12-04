# Model Prefetch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Start the MobileCLIP download before a file is chosen and show a clear readiness state, without changing the model or inference.

**Architecture:** A new `prepare/ready` worker message lets the model load ahead of classification. The engine, app controller and sorter snapshot expose that state; landing and `/app` trigger it on explicit intent. The worker stays the only module importing transformers.js.

**Tech Stack:** TypeScript, Svelte 5 runes, Bun tests, Playwright E2E.

**Spec:** `docs/superpowers/specs/2026-12-04-model-prefetch-design.md`

## Global Constraints

- Worker protocol changes must be consistent in `src/lib/model/protocol.ts`; progress stays global
  without `id`.
- `worker.ts` remains the only module importing `@huggingface/transformers`.
- Keep `Xenova/mobileclip_b` q8/WASM. No WebGPU, no batch-size or threshold changes.
- No `/api` requests in guest flows; Hugging Face model downloads are allowed.
- A failed prepare must not poison later classify; the existing `load()` retry behavior stays.
- Svelte 5 runes, English UI strings, semantic Tailwind tokens, reduced motion intact.
- Git writes are blocked in opencode sessions: the human runs every commit step.

## Review Focus

- Hover/focus then click must not start two parallel downloads — Task 2.
- A network failure while preparing must still allow a later classify — Task 1.
- Guest E2E keeps zero `/api` requests while prefetch is active — Task 2.
- Readiness line must not change layout at 390px or break dark mode — Task 2.
- Browsers without `requestIdleCallback` must still prefetch on `/app` — Task 2.

---

### Task 1: Protocol, engine and worker

**Files:**
- Modify: `src/lib/model/protocol.ts`, `src/lib/model/worker.ts`, `src/lib/model/engine.ts`
- Test: `src/lib/model/engine.test.ts` (extend existing FakeWorker harness)

**Interfaces:**
- Produces:
  - `PrepareRequest = { type: "prepare"; id: string }`
  - `ReadyResponse = { type: "ready"; id: string }`
  - `Engine.prepare(): Promise<void>`

- [ ] **Step 1: Write the failing engine test**

In `engine.test.ts` add a case: `engine.prepare()` posts exactly `{ type: "prepare", id: "req-1" }`;
emitting `{ type: "ready", id: "req-1" }` resolves it; an `error` response with that id rejects it;
a stray `ready` id is ignored. Extend `WorkerRequest`/`WorkerResponse` imports accordingly.

- [ ] **Step 2: Run it to verify it fails**

Run: `bun run test src/lib/model/engine.test.ts`
Expected: FAIL — `engine.prepare` is not a function / types missing.

- [ ] **Step 3: Add protocol and worker handling**

In `protocol.ts`, define `PrepareRequest` and `ReadyResponse`, add them to `WorkerRequest` and
`WorkerResponse`. In `worker.ts`, extend `handle()` with a `prepare` branch: `await load()`,
then post `{ type: "ready", id: request.id }`; reuse the existing catch/error path.

- [ ] **Step 4: Implement `Engine.prepare()`**

Mirror `classify()` using the same `pending` map and id counter; resolve on `ready`, reject on
`error`. No new worker is created.

- [ ] **Step 5: Run the test and gate**

Run: `bun run test src/lib/model/engine.test.ts`, then `bun run typecheck`, `bun run lint`.
Expected: PASS, no type/lint errors.

- [ ] **Step 6: Commit**

Human runs:
```bash
git add src/lib/model/protocol.ts src/lib/model/worker.ts src/lib/model/engine.ts src/lib/model/engine.test.ts
git commit -m "feat: add worker prepare message for model prefetch"
```

### Task 2: App state, triggers and UI

**Files:**
- Modify: `src/lib/app/types.ts`, `src/lib/app/controller.ts`, `src/lib/app/controller.test.ts`,
  `src/lib/sorter/controller.ts`, `src/lib/sorter/controller.test.ts`,
  `src/lib/pages/LandingPage.svelte`, `src/lib/pages/AppPage.svelte`,
  `tests/e2e/photo-flow.spec.ts` (or a new focused E2E spec)
- Modify: `docs/superpowers/specs/2026-12-04-model-prefetch-design.md` only if a builder ruling
  changes the agreed behavior.

**Interfaces:**
- Consumes: `Engine.prepare()` from Task 1.
- Produces: `AppController.prepareModel(): Promise<void>`; `SorterSnapshot.modelReady: boolean`,
  `preparingModel: boolean`.

- [ ] **Step 1: Extend app and sorter state**

Add `prepareModel()` to `AppController` and delegate to `engine.prepare()`. Add `modelReady` and
`preparingModel` to `SorterSnapshot`; set `preparingModel` while prepare is in flight, `modelReady`
when it resolves or a classify succeeds. Keep a single in-flight promise so repeated calls dedupe.

- [ ] **Step 2: Unit-test the state transitions**

In `sorter/controller.test.ts` and `app/controller.test.ts`, assert: prepare begins →
`preparingModel` true; ready → `modelReady` true and `preparingModel` false; a second
`prepareModel()` while in flight returns the same promise; failure resets `preparingModel` and does
not set `modelReady`.

- [ ] **Step 3: Wire UI triggers**

In `LandingPage.svelte`, on `pointerenter` and `focus` of the "Try without account" link call
`app.prepareModel()` once. In `AppPage.svelte` onMount, schedule the same call with
`requestIdleCallback` or `setTimeout(0)` fallback. Never call on plain landing load.

- [ ] **Step 4: Show readiness**

In `AppPage.svelte`, replace the empty-state text with a calm line: while preparing show
`Preparing model: {percent}%`, when ready show `Model ready — sorting starts immediately`,
otherwise keep the current first-run hint. Keep the existing "Loading model" progress panel for
the in-flight-first-classify case.

- [ ] **Step 5: E2E and full gate**

Add/adjust a guest E2E case: hover the landing CTA, open `/app`, assert no `/api` requests and that
the readiness line appears or progresses. Run `bun run test:e2e tests/e2e/photo-flow.spec.ts`,
then `bun run validate`, `bun run quality`, `git diff --check`.
Expected: all green, zero `/api` requests.

- [ ] **Step 6: Commit**

Human runs:
```bash
git add -A
git commit -m "feat: prefetch the model on user intent and show readiness"
```
Check `git status -sb` first; unrelated brand-icon work must not be included.
