import type { CategoryStore } from "./types";

/** One hint per label, aligned with the active category list. */
export function hintsForLabels(
  profiles: readonly { label: string; hint: string }[],
  labels: readonly string[],
): string[] {
  const byLabel = new Map(profiles.map((profile) => [profile.label, profile.hint]));

  return labels.map((label) => byLabel.get(label) ?? "");
}

/** Opens a short-lived store connection and closes it after reading profiles. */
export async function loadHints(
  openStore: () => Promise<CategoryStore>,
  labels: readonly string[],
): Promise<string[]> {
  const store = await openStore();

  try {
    return hintsForLabels(await store.all(), labels);
  } finally {
    store.close();
  }
}
