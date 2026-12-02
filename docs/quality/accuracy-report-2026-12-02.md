# Accuracy of the photo-archive preset on a blind 120-photo sample

## Data and method

- Sample: 120 images chosen from `sample-images-main.zip` with `random.Random(20261202)`.
- Ground truth was assigned from the images alone, before any model output was inspected:
  `docs/quality/accuracy-sample-2026-12-02.json`.
- Predictions come from one guest run on `/app` with the photo-archive preset and
  `MIN_CONFIDENCE = 0.55`: `docs/quality/accuracy-predictions-2026-12-02.json`.
- Allowed ground-truth classes: the seven preset labels plus `other` for photos that fit none.
  The sample contains no `art` images.

## Headline numbers

| Metric | Value |
|---|---|
| Sorted | 111 / 120 (92.5%) |
| Review | 9 / 120 (7.5%) |
| Accuracy over sorted photos | 78 / 111 = 70.3% |
| Effective accuracy (review counts as error) | 78 / 120 = 65.0% |
| Macro precision (7 model classes) | 0.711 |
| Macro recall (7 model classes) | 0.595 |
| Macro F1 (7 model classes) | 0.587 |
| Weighted precision (support-weighted, 7 classes) | 0.845 |
| Weighted recall (support-weighted, 7 classes) | 0.678 |
| Weighted F1 (support-weighted, 7 classes) | 0.697 |

Macro metrics use all seven model classes with `zero_division = 0`, so `art` (zero support)
contributes 0 to the average. Excluding it would give macro recall 0.695 and macro F1 0.685.

## Confusion matrix

Rows are ground truth, columns are the assigned category (`review` for deferred photos).

| Truth ↓ / Predicted → | people | food | animals | nature | architecture | art | transport | review |
|---|---|---|---|---|---|---|---|---|
| people (17) | **1** | 1 | 2 | 2 | 1 | 7 | 0 | 3 |
| food (2) | 0 | **2** | 0 | 0 | 0 | 0 | 0 | 0 |
| animals (39) | 0 | 0 | **29** | 8 | 0 | 0 | 0 | 2 |
| nature (44) | 0 | 0 | 2 | **36** | 0 | 5 | 0 | 1 |
| architecture (7) | 0 | 0 | 0 | 0 | **5** | 0 | 1 | 1 |
| art (0) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| transport (6) | 0 | 0 | 0 | 1 | 0 | 0 | **5** | 0 |
| other (5) | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 2 |

## Per-class metrics

| Class | TP | FP | FN | Precision | Recall | F1 |
|---|---|---|---|---|---|---|
| people | 1 | 0 | 16 | 1.000 | 0.059 | 0.111 |
| food | 2 | 1 | 0 | 0.667 | 1.000 | 0.800 |
| animals | 29 | 4 | 10 | 0.879 | 0.744 | 0.806 |
| nature | 36 | 11 | 8 | 0.766 | 0.818 | 0.791 |
| architecture | 5 | 1 | 2 | 0.833 | 0.714 | 0.769 |
| art | 0 | 15 | 0 | 0.000 | n/a | n/a |
| transport | 5 | 1 | 1 | 0.833 | 0.833 | 0.833 |

`art` has no true positives because the sample contains no artwork; its 15 predictions are all
wrong. Recall is therefore not meaningful for that class, but precision is.

## Accuracy by score bucket

| Candidate score | Sorted | Correct | Accuracy |
|---|---|---|---|
| 0.55–0.65 | 10 | 5 | 50.0% |
| 0.65–0.80 | 20 | 8 | 40.0% |
| 0.80–1.00 | 81 | 65 | 80.2% |

Confidence is informative at the top end, but the 0.55–0.65 band is a coin flip on this sample.

## Findings

- **`art` is the biggest false-positive sink**: 15 / 120 assignments, all wrong. It absorbs
  seven portraits, five flower/nature shots and three `other` objects.
- **`people` recall is 1 / 17**: most portraits go to `art` (7) or review (3). Removing or
  narrowing `art` is likely a bigger win than any threshold change.
- **`animals` and `nature` are the strongest classes** but confuse with each other: 8 nature
  photos became `animals`, 2 animal photos became `nature`.
- **Rare classes are fragile**: `food` had only two images, both correct; one sepia street went
  to `transport` instead of `architecture`, and one boat went to `nature` instead of `transport`.
- **`other` has no model equivalent**: 3 of 5 were filed under `art`, 2 went to review. Some
  error here is unavoidable with a closed label set.
- **Review quality**: 7 of the 9 deferred photos do have a valid preset class in ground truth
  (3 people, 2 animals, 1 nature, 1 architecture); only 2 are genuinely `other`.

## Threshold replay

Replaying `MIN_CONFIDENCE` on the same scores, without changing any candidate:

| Threshold | Sorted | Wrong sorted | Accuracy over sorted | Effective accuracy | Review |
|---|---|---|---|---|---|
| 0.55 (current) | 111 | 33 | 70.3% | **65.0%** | 9 |
| 0.60 | 107 | 32 | 70.1% | 62.5% | 13 |
| 0.62 | 104 | 29 | 72.1% | 62.5% | 16 |
| 0.65 | 101 | 28 | 72.3% | 60.8% | 19 |
| 0.70 | 92 | 24 | 73.9% | 56.7% | 28 |

The 0.55–0.65 band contains only ten photos: five correct, five wrong. Raising the threshold
removes five wrong assignments but also five correct ones, so effective accuracy falls. On this
sample 0.55 is the best of the tested thresholds for maximizing correctly sorted photos; the
larger quality problem is the `art`/`people` confusion, not the threshold.

## Limitations

- Ground truth is one person's judgement on 120 images; `other` is a subjective bucket.
- The sample has no `art` images, so `art` recall cannot be measured.
- This is a small, random, sepia-heavy collection — not a representative photo library.
- Accuracy is measured against the preset label set; a different label set changes every number.
