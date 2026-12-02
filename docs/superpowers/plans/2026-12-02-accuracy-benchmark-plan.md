# Accuracy Benchmark Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce a blind-labelled 120-image sample, real per-class accuracy metrics for the current preset and score threshold, and a reproducible report.

**Architecture:** Three sequential, self-contained steps: a fixed random sample with blind labels, a guest browser run with the photo-archive preset that saves raw predictions, and a pure Python metrics step that writes the report. Each step stores its output in `docs/quality/` so the next one can be reproduced independently.

**Tech Stack:** Python 3 (`zipfile`, `random`, `json`), Pillow/ImageMagick contact sheets, Bun/Vite dev server, in-app browser, IndexedDB.

**Spec:** `docs/superpowers/specs/2026-12-02-accuracy-benchmark-design.md`

## Global Constraints

- Seed `20261202`; 120 image numbers from 1..2000; no resampling between tasks.
- Allowed ground-truth labels: `people`, `food`, `animals`, `nature`, `architecture`, `art`,
  `transport`, `other`.
- Blind rule: no candidate, category, score or margin may be visible while labelling.
- Tie rule: choose the dominant subject; for a flower with an insect, choose `nature`; for a
  sepia/colour-toned photo, ignore the style and label the subject.
- No model, prompt, UI, dependency or IndexedDB schema changes. No secrets or `.env` edits.
- Report and code in English; git write commands are blocked in opencode sessions, so the human
  runs commit steps.

## Review Focus

- An `other` image must not be forced into a preset class — Task 1 labels from images alone.
- Duplicate or near-duplicate images still get one label each — Task 1 verifies 120 unique keys.
- Score replay must change only the review decision, never the candidate — Task 3 asserts this.
- Effective accuracy must count review as an error — Task 3 checks the formula on a tiny fixture.
- The report must state that ground truth is subjective and the sample is small — Task 3.

---

### Task 1: Fixed sample and blind labels

**Files:**
- Create: `docs/quality/accuracy-sample-2026-12-02.json`
- Temporary: `/tmp/opencode/accuracy-120.zip`, contact sheets in `/tmp/opencode/accuracy-sheets/`

**Interfaces:**
- Produces: JSON `{ "seed": 20261202, "labels": { "image-N.jpg": "label" } }` with exactly 120
  entries; every label from the allowed set.

- [ ] **Step 1: Generate the sample**

Run Python: `random.Random(20261202).sample(range(1, 2001), 120)`, copy those entries from
`/home/kramarich/Загрузки/sample-images-main.zip` into `/tmp/opencode/accuracy-120.zip` under
flat names `image-N.jpg`. Keep the sorted ID list in `/tmp/opencode/accuracy-120-ids.txt`.

- [ ] **Step 2: Build blind contact sheets**

Render six sheets of 20 images with only `image-N.jpg` under each thumbnail — no model data.
Use `magick montage` with numbered filenames.

- [ ] **Step 3: Label blind**

Inspect all six sheets and assign one allowed label per image. Write
`docs/quality/accuracy-sample-2026-12-02.json`. Apply the tie rule from Global Constraints.

- [ ] **Step 4: Verify the label file**

Assert with Python: 120 unique keys matching the ID list, all labels in the allowed set, no empty
values. Report the class counts.

- [ ] **Step 5: Commit**

Human runs:
```bash
git add docs/quality/accuracy-sample-2026-12-02.json
git commit -m "test: add blind labels for 120-photo accuracy sample"
```

### Task 2: Guest model run and raw predictions

**Files:**
- Create: `docs/quality/accuracy-predictions-2026-12-02.json`

**Interfaces:**
- Consumes: `/tmp/opencode/accuracy-120.zip` from Task 1 and the photo-archive preset in the UI.
- Produces: JSON array of 120 rows with `source`, `category`, `candidate`, `runnerUp`, `score`,
  `margin`, `status`.

- [ ] **Step 1: Serve the archive**

Add or reuse a route on :8765 serving `/tmp/opencode/accuracy-120.zip`; keep the Vite dev server
on :3000. Do not touch foreign servers.

- [ ] **Step 2: Run the guest flow**

Open `/app`, apply the preset through the real button and confirmation dialog, upload the ZIP via
in-page `fetch`/`DataTransfer` (the browser upload tool has a 5 MiB limit), wait for the result.

- [ ] **Step 3: Save predictions**

Read the newest run from IndexedDB `runs`, write the 120 rows to
`docs/quality/accuracy-predictions-2026-12-02.json`. Assert zero `/api` requests and zero console
errors; assert every source appears in the Task 1 label file.

- [ ] **Step 4: Commit**

Human runs:
```bash
git add docs/quality/accuracy-predictions-2026-12-02.json
git commit -m "test: save benchmark predictions for the labelled sample"
```

### Task 3: Metrics and report

**Files:**
- Create: `docs/quality/accuracy-report-2026-12-02.md`

**Interfaces:**
- Consumes: both JSON files from Tasks 1 and 2.
- Produces: a Markdown report with confusion matrix, per-class metrics, threshold comparison and
  limitations.

- [ ] **Step 1: Compute metrics in Python**

For each image compare ground truth to `category` when `status === "sorted"`, and treat `review`
as an error in "effective accuracy". Compute: confusion matrix; precision/recall/F1 per class
(both macro and weighted); accuracy over sorted; effective accuracy; review count and how many
review items are `other` in ground truth; accuracy by score bucket 0.55-0.65 / 0.65-0.8 / 0.8-1.0.

- [ ] **Step 2: Replay the 0.65 threshold**

For every row with `score < 0.65` that was sorted at 0.55, mark it as review with the same
`candidate`. Recompute sorted accuracy and effective accuracy. Assert the candidate is unchanged
for all 120 rows.

- [ ] **Step 3: Verify the metrics**

Assert totals sum to 120, all rates are within [0, 1], and the formula
`effective accuracy = correct sorted / 120` on a three-row fixture. Run `bun run docs:lint` on the
report.

- [ ] **Step 4: Write the report**

Include the exact numbers, one short verdict on `MIN_CONFIDENCE = 0.55`, and an explicit
limitations paragraph: subjective labels, `other` bucket, 120-image sample, no claim about the
whole collection.

- [ ] **Step 5: Commit**

Human runs:
```bash
git add docs/quality/accuracy-report-2026-12-02.md
git commit -m "docs: report accuracy of the photo-archive preset on a blind sample"
```
