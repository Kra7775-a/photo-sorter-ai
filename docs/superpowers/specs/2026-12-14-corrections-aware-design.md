# Corrections-aware classification — design (2026-12-14, phase 3/3)

## Intent

Close the accuracy gap found in the 2026-12-02 blind benchmark (people recall 1/17, 15 false `art`)
by letting local review decisions become class prototypes, without any server or model replacement.

## Goals

- Derive one embedding prototype per category from photos the user moved into that category.
- Blend the prototype into the text embeddings used during classification.
- Measure accuracy before and after on the existing 120-photo labelled sample.

## Non-goals

- No fine-tuning, no model swap, no WebGPU, no changes to the ZIP contract.
- No automatic application of prototypes to already sorted archives.
- Phase 3 is implemented only after phases 1–2 and a measurement spike confirm the gain.

## Constraints

- Depends on phase 1 vault: corrected photos have embeddings and a final `category`.
- Require at least 3 examples per category before a prototype is used; otherwise ignore it.
- Normalize and average example embeddings, then blend with the label's text embedding:
  `blend = normalize(0.7 * text + 0.3 * prototype)`. The 0.7/0.3 weights are the first spike
  candidate, not a permanent constant.
- Prototypes are computed once per label set and cached in the worker, like text embeddings.
- Only decisions recorded by `recordCorrection` count; Skip/null never creates a prototype.
- Sync still sends only `string[]` labels; prototypes stay local.

## Review Focus

- A category with 0–2 examples must not change predictions (unit test).
- Correction history with renamed labels still resolves to the right prototype (`store.rename`
  migrates history).
- Blending is deterministic and does not mutate cached text embeddings.
- Accuracy report is regenerated from the same 120 labelled sample; if the score does not improve,
  the change is reverted.
- Guest E2E still makes zero `/api` requests.

## Builder's calls

Final blend weight after measurement and whether to expose an on/off switch (recommended: off by
default until the accuracy gain is proven).
