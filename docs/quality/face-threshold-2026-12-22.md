# Face clustering threshold measurement (2026-12-22)

## Method

- Source: 200 random images from `sample-images-main.zip`, run through the local Human face worker in Chromium. 17 images contained a face (one each).
- Same-person pairs: each original face crop against 3 realistic variants (0.8x scale with JPEG quality 0.6, original scale at quality 0.5 with +8% brightness, 1.15x scale at quality 0.75 with -8% brightness), re-embedded by the same model. 38 valid variant embeddings.
- Different-person pairs: every cross-identity pair among the 17 originals and 38 variants, 1413 pairs.
- Similarity: cosine on the 1024-d descriptors.

## Results

| Pair type | Pairs | Mean | Min | Max |
|---|---|---|---|---|
| Same person | 38 | 0.871 | **0.708** | 0.998 |
| Different people | 1413 | 0.327 | -0.1 | **0.570** |

Threshold sweep by F1 (positive = same person):

| Threshold | Precision | Recall | F1 |
|---|---|---|---|
| 0.50 | 0.535 | 1.000 | 0.697 |
| 0.60 | 1.000 | 1.000 | 1.000 |
| 0.64 (chosen) | 1.000 | 1.000 | 1.000 |
| 0.70 | 1.000 | 1.000 | 1.000 |
| 0.80 | 1.000 | 0.947 | 0.973 |

`FACE_THRESHOLD` is 0.64, the midpoint of the gap (0.570–0.708), maximizing the margin on both
sides.

## Limitations

- 17 identities is small, and the variants of one crop vary less than two real photos of a person
  (different pose, lighting, age), so the same-person minimum is likely optimistic.
- No sibling or child pairs were labelled; the docs of the embedding model note those can score
  lower.
- Re-measure with a larger labelled set, ideally real multi-photo identities, before trusting the
  threshold for a large library.
