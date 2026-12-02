export const PROMPT_TEMPLATES = [
  "a photo of {label}",
  "a picture of {label}",
  "an image of {label}",
  "a photograph of {label}",
] as const;

const HINT_TEMPLATE = "a photo of {label}, {hint}";

function cleanHint(hint: string | undefined): string {
  return hint?.trim() ?? "";
}

/** Number of prompts generated for each label, aligned with `labels`. */
export function promptCounts(
  labels: readonly string[],
  hints: readonly (string | undefined)[] = [],
): number[] {
  return labels.map((_, index) => PROMPT_TEMPLATES.length + (cleanHint(hints[index]) ? 1 : 0));
}

/** Expands every template per label, in label-major order. */
export function labelPrompts(
  labels: readonly string[],
  hints: readonly (string | undefined)[] = [],
): string[] {
  return labels.flatMap((label, index) => {
    const prompts = PROMPT_TEMPLATES.map((template) => template.replace("{label}", label));
    const hint = cleanHint(hints[index]);

    if (hint !== "") {
      prompts.push(HINT_TEMPLATE.replace("{label}", label).replace("{hint}", hint));
    }

    return prompts;
  });
}

function averageAndNormalize(group: readonly number[][]): number[] {
  const dimension = group[0]?.length ?? 0;
  const mean = Array.from(
    { length: dimension },
    (_, index) => group.reduce((sum, vector) => sum + (vector[index] ?? 0), 0) / group.length,
  );
  const magnitude = Math.hypot(...mean);

  if (magnitude === 0) {
    return Array.from({ length: dimension }, () => 0);
  }

  return mean.map((value) => value / magnitude);
}

/** Averages consecutive embeddings per label and L2-normalizes each mean. */
export function averageLabelEmbeddings(
  embeddings: readonly number[][],
  counts?: readonly number[],
): number[][] {
  const sizes =
    counts ??
    Array.from(
      { length: Math.ceil(embeddings.length / PROMPT_TEMPLATES.length) },
      () => PROMPT_TEMPLATES.length,
    );
  const averaged: number[][] = [];
  let start = 0;

  for (const size of sizes) {
    if (size <= 0) {
      continue;
    }
    averaged.push(averageAndNormalize(embeddings.slice(start, start + size)));
    start += size;
  }

  return averaged;
}
