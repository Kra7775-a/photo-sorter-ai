import type { CategoryStore, Correction } from "./types";

/** A frequent local category confusion and the hint edit it suggests. */
export type CorrectionInsight = {
  from: string;
  to: string;
  count: number;
  suggestion: string;
};

/** The three most frequent confusions, with a hint suggestion for the target. */
export function summarizeCorrections(corrections: readonly Correction[]): CorrectionInsight[] {
  const counts = new Map<string, { from: string; to: string; count: number }>();

  for (const { from, to } of corrections) {
    if (from === to) {
      continue;
    }
    const key = JSON.stringify([from, to]);
    const existing = counts.get(key);
    if (existing === undefined) {
      counts.set(key, { from, to, count: 1 });
    } else {
      existing.count += 1;
    }
  }

  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
    .slice(0, 3)
    .map(({ from, to, count }) => ({
      from,
      to,
      count,
      suggestion: `${to}: photos suggested as ${from} were moved here — add a hint describing what belongs here`,
    }));
}

/** Reads corrections through a short-lived local store and closes it. */
export async function loadInsights(
  openStore: () => Promise<CategoryStore>,
): Promise<CorrectionInsight[]> {
  const store = await openStore();

  try {
    return summarizeCorrections(await store.corrections());
  } finally {
    store.close();
  }
}
