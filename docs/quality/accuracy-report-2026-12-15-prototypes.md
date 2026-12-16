# Corrections-aware prototypes: accuracy decision (2026-12-15)

## Decision

**Keep the feature.** On the 90 held-out images, effective accuracy rose from
62/90 (68.9%) to 75/90 (83.3%), a gain of **+14.4 percentage points**, well above
the +2 pp keep rule. Overall effective accuracy rose from 80/120 (66.7%) to
100/120 (83.3%).

The comparison is against the first run of this session, not the December
baseline (78/120 = 65.0%), to control for model and environment variability. It
does not include a separate order/warm-up control run; the script and raw artifact
contain only the baseline run and the run with prototypes, so run order cannot be
fully ruled out as a contributing factor.

## Data and method

- Sample: `/tmp/opencode/accuracy-120.zip`, recreated from
  `sample-images-main.zip` with `random.Random(20261202).sample(range(1, 2001), 120)`
  and flat names `image-N.jpg`. The 120 IDs match
  `docs/quality/accuracy-sample-2026-12-02.json` exactly (33,239,863 bytes).
- Ground truth is the blind label file; it was not changed. Ground truth for
  training images was used only as the `to` value of their Correction records;
  no held-out label influenced prototype construction.
- Both runs used the same guest `/app` flow: photo-archive preset applied through
  the UI, unchanged `MIN_CONFIDENCE`, the same model, dtype, device and batch
  size. No model, ZIP, report or review behavior was changed.
- Run 1 started with empty IndexedDB: no indexed photos, no corrections, so the
  worker used text embeddings only. Rows came from the newest run in the v5
  `runs` store; photo embeddings came from `photoIndex` (Int8, quantized ×127).
- For run 2, 30 Correction records were written to `corrections`, the page was
  reloaded and the same ZIP was sorted again. The app loaded prototypes once
  via `allIndexedPhotos()` + `corrections()` before sorting.
- Effective accuracy = correctly sorted photos / total, with `review` counted
  as an error (same method as the 2026-12-02 report). Per-class precision,
  recall and F1 use `zero_division = 0` for macro/weighted averages; recall is
  shown as n/a when a class has zero support.
- Both runs made **0 app-server `/api` requests** and logged **0 console errors**.
  Hugging Face model-cache fetches are external and are not app API traffic.

## Training split

- Deterministic seed `20261215`: shuffle each label's sorted ground-truth IDs
  with `mulberry32(20261215)`, take `min(3, available)` per preset label, then
  fill the remaining places by round-robin over labels with the largest
  remaining pools (ties by label name) until 30 are selected.
- 30 images were selected; all 30 were present in the baseline photo index and
  used. The remaining 90 are held out. `other` is not a preset label, so it is
  never trained on. `food` has only two examples and `art` has none, so neither
  reaches the three-example minimum and neither gets a prototype.
- Prototype example counts: people 6, food 2, animals 6, nature 6,
  architecture 5, art 0, transport 5. Only people, animals, nature,
  architecture and transport produced a prototype; the other labels kept their
  text embedding unchanged.

| Label | Training images (`image-N.jpg`) |
|---|---|
| people | 784, 1467, 1120, 138, 955, 329 |
| food | 1288, 1037 |
| animals | 1089, 508, 631, 450, 1381, 319 |
| nature | 922, 154, 310, 1250, 906, 460 |
| architecture | 485, 773, 683, 1821, 411 |
| art | — |
| transport | 1609, 1119, 1, 1098, 1610 |

Each correction used `source`/`archivedName` from the baseline photo index,
`from` = baseline category, `to` = ground-truth label, under run id
`accuracy-train-20261215`.

## Headline numbers

| Metric | Baseline (text only) | With prototypes | Delta |
|---|---|---|---|
| Sorted / review (all 120) | 112 / 8 | 114 / 6 | +2 / −2 |
| Correct sorted (all 120) | 80 | 100 | +20 |
| Accuracy over sorted (all 120) | 71.4% | 87.7% | +16.3 pp |
| **Effective accuracy (all 120)** | **66.7%** | **83.3%** | **+16.7 pp** |
| Sorted / review (held-out 90) | 83 / 7 | 86 / 4 | +3 / −3 |
| Correct sorted (held-out 90) | 62 | 75 | +13 |
| Accuracy over sorted (held-out 90) | 74.7% | 87.2% | +12.5 pp |
| **Effective accuracy (held-out 90)** | **68.9%** | **83.3%** | **+14.4 pp** |
| Weighted F1 (7 classes, held-out) | 0.749 | 0.870 | +0.121 |

Macro precision on the held-out set falls from 0.603 to 0.504 (macro recall
0.464 → 0.553, macro F1 0.479 → 0.512). Macro metrics divide by all seven
labels equally: the sample has no `art` images and only held-out food support
is zero, so precision for those two labels is 0 under `zero_division = 0`, and
the two new false positives in `people`/`transport` lower the average. The
support-weighted F1 rises, and the decision rests on effective accuracy.

## Per-class metrics on the held-out set

Baseline (text embeddings only):

| Class | TP | FP | FN | Support | Precision | Recall | F1 |
|---|---|---|---|---|---|---|---|
| people | 1 | 0 | 10 | 11 | 1.000 | 0.091 | 0.167 |
| food | 0 | 1 | 0 | 0 | 0.000 | n/a | 0.000 |
| animals | 26 | 3 | 7 | 33 | 0.897 | 0.788 | 0.839 |
| nature | 33 | 7 | 5 | 38 | 0.825 | 0.868 | 0.846 |
| architecture | 1 | 1 | 1 | 2 | 0.500 | 0.500 | 0.500 |
| art | 0 | 9 | 0 | 0 | 0.000 | n/a | 0.000 |
| transport | 1 | 0 | 0 | 1 | 1.000 | 1.000 | 1.000 |

With prototypes:

| Class | TP | FP | FN | Support | Precision | Recall | F1 |
|---|---|---|---|---|---|---|---|
| people | 5 | 2 | 6 | 11 | 0.714 | 0.455 | 0.556 |
| food | 0 | 0 | 0 | 0 | 0.000 | n/a | 0.000 |
| animals | 32 | 4 | 1 | 33 | 0.889 | 0.970 | 0.928 |
| nature | 36 | 3 | 2 | 38 | 0.923 | 0.947 | 0.935 |
| architecture | 1 | 1 | 1 | 2 | 0.500 | 0.500 | 0.500 |
| art | 0 | 0 | 0 | 0 | 0.000 | n/a | 0.000 |
| transport | 1 | 1 | 0 | 1 | 0.500 | 1.000 | 0.667 |

## What changed

- 23 of 90 held-out predictions changed: 14 wrong → correct, 1 correct →
  wrong, 8 wrong → wrong. Net +13 correct.
- The `art` false-positive sink on the held-out set disappeared: 9 → 0. Four
  portraits moved from `art` to `people` (people TP 1 → 5), and flowers/objects
  moved to `nature`.
- `animals` and `nature` recalls rose from 0.788/0.868 to 0.970/0.947; one held-out
  architecture photo returned from review to `architecture`, and one transport
  photo stayed correct.
- The 0.7/0.3 blend weight was not tuned in this spike; it is the spec's first
  candidate and passed the keep rule as-is.

## Limitations

- One small, sepia-heavy, randomly sampled collection; ground truth is one
  person's judgement and `other` is subjective.
- Held-out support is zero for `food` and `art`, so those rows of the per-class
  table carry no recall information. The gain is dominated by `people`,
  `animals` and `nature`.
- Prototypes come from 30 images labelled by the same judgement used for the
  held-out labels; the measured gain applies to this split and this preset,
  not to every photo library.
- Prototypes only affect archives sorted after the corrections exist; already
  sorted archives are not rewritten.
- Indexed capture is best effort: an occasional failed thumbnail batch leaves
  fewer indexed photos, which can reduce the number of usable training
  examples. In the recorded measurement all 30 selected images were available.

## Reproduction

- `bun scripts/measure-prototypes.ts` needs Vite on :3000 and the ZIP at
  `/tmp/opencode/accuracy-120.zip`; it writes
  `docs/quality/accuracy-prototypes-2026-12-15.json` with raw rows for both
  runs, the split and all metrics.
- No separate control run is recorded; the JSON holds only the baseline and the
  prototype run.
