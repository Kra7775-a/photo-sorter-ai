# Accuracy benchmark on a labelled sample — design (2026-12-02)

## Intent

Every quality decision so far (prompt ensembling, the photo-archive preset, `MIN_CONFIDENCE`
0.55) was judged by the review share. The dataset has no ground truth, so we never measured
classification accuracy. This task produces a small labelled sample and real metrics.

## Goals

- Label 120 randomly chosen photos **blind**, before looking at model output.
- Measure per-class precision/recall, overall accuracy and review correctness.
- Compare `MIN_CONFIDENCE` 0.55 and 0.65 on the same predictions.
- Produce a reproducible report and label file.

## Non-goals

- Model changes, prompt changes or product UI changes.
- A full accuracy claim about the whole 2000-image collection (the sample is small).
- Uploading anything anywhere: ZIP is served only to the local browser.

## Constraints

- Sample fixed by seed `20261202` so the run can be reproduced.
- Ground-truth labels use the seven English preset labels plus `other` for photos that do not
  fit any category (objects, abstract images, documents/screenshots).
- Labels are assigned from the images alone; predictions stay hidden until labelling is done.
- No new dependencies, no `.env`/secret changes, no IndexedDB schema changes.
- UI strings and report text in English; code/identifiers English.

## Method

1. Select 120 image numbers from 1..2000 with `random.Random(20261202).sample(...)`; copy them
   from `sample-images-main.zip` into `/tmp/opencode/accuracy-120.zip` and serve on :8765.
2. Build contact sheets containing only filenames (no candidate, score or category), assign one
   ground-truth label per image by eye, and save `docs/quality/accuracy-sample-2026-12-02.json`.
3. Open `/app` as a guest, apply the photo-archive preset through the UI, upload the 120-image
   ZIP, and read the run rows from IndexedDB (`category`, `candidate`, `score`, `margin`,
   `status`).
4. Compute:
   - confusion matrix over seven labels + `other`;
   - per-class precision/recall/F1 and macro averages;
   - accuracy over photos that were sorted, and "effective accuracy" where review counts as an
     error;
   - review quality: how many review items were genuinely hard or `other`;
   - accuracy by score bucket (0.55-0.65, 0.65-0.8, 0.8-1.0);
   - replay at `MIN_CONFIDENCE` 0.65 using the same scores: which photos would return to review
     and whether that fixes wrong assignments.
5. Write `docs/quality/accuracy-report-2026-12-02.md` with the numbers, the limitations of a
   subjective small sample, and a verdict on the 0.55 threshold.

## Builder's calls

Exact per-image labels and the `other` boundary; whether to commit the per-image label file
(recommended: yes, for reproducibility).
