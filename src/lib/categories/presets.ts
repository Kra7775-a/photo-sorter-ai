/** A locally saved, named category setup. Hints are aligned with labels by index. */
export type SavedPreset = {
  id: string;
  name: string;
  labels: string[];
  hints: string[];
};

export const PRESETS_STORAGE_KEY = "photo-sorter-presets";

const MAX_PRESETS = 12;

/** Trims labels and drops empty ones, keeping each surviving hint aligned by index. */
function align(
  rawLabels: readonly unknown[],
  rawHints: readonly unknown[] | undefined,
): { labels: string[]; hints: string[] } {
  const labels: string[] = [];
  const hints: string[] = [];

  rawLabels.forEach((value, index) => {
    const label = typeof value === "string" ? value.trim() : "";
    if (!label) {
      return;
    }

    const hint = rawHints?.[index];
    labels.push(label);
    hints.push(typeof hint === "string" ? hint.trim() : "");
  });

  return { labels, hints };
}

/** Returns a valid preset or null for a malformed stored entry. */
function sanitizeEntry(value: unknown): SavedPreset | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const entry = value as Record<string, unknown>;
  if (typeof entry.id !== "string" || !entry.id.trim()) {
    return null;
  }
  if (typeof entry.name !== "string" || !entry.name.trim()) {
    return null;
  }
  if (!Array.isArray(entry.labels)) {
    return null;
  }

  const rawHints = Array.isArray(entry.hints) ? entry.hints : undefined;
  const { labels, hints } = align(entry.labels, rawHints);
  if (labels.length === 0) {
    return null;
  }

  return { id: entry.id.trim(), name: entry.name.trim(), labels, hints };
}

/** Reads presets from localStorage, ignoring malformed data and capping the list. */
export function loadPresets(storage: Pick<Storage, "getItem">): SavedPreset[] {
  const raw = storage.getItem(PRESETS_STORAGE_KEY);
  if (raw === null) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }

  const presets: SavedPreset[] = [];
  for (const item of parsed) {
    if (presets.length >= MAX_PRESETS) {
      break;
    }

    const saved = sanitizeEntry(item);
    if (saved) {
      presets.push(saved);
    }
  }

  return presets;
}

/** Writes presets to localStorage, capping the list at the storage limit. */
export function writePresets(
  storage: Pick<Storage, "setItem">,
  presets: readonly SavedPreset[],
): void {
  storage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets.slice(0, MAX_PRESETS)));
}

/** Adds a named preset, rejecting empty/duplicate names and over-limit saves. */
export function saveNamedPreset(
  presets: readonly SavedPreset[],
  name: string,
  labels: readonly string[],
  hints: readonly string[],
  id: string,
): { presets: SavedPreset[]; error?: string } {
  const trimmedName = typeof name === "string" ? name.trim() : "";
  if (!trimmedName) {
    return { presets: [...presets], error: "Enter a name for the preset." };
  }

  const lowerName = trimmedName.toLowerCase();
  if (
    presets.some((item) => typeof item.name === "string" && item.name.toLowerCase() === lowerName)
  ) {
    return {
      presets: [...presets],
      error: `A preset named "${trimmedName}" already exists.`,
    };
  }
  if (presets.length >= MAX_PRESETS) {
    return { presets: [...presets], error: "You can save at most 12 presets." };
  }

  const { labels: cleanLabels, hints: cleanHints } = align(labels, hints);
  if (cleanLabels.length === 0) {
    return {
      presets: [...presets],
      error: "Add at least one category before saving a preset.",
    };
  }

  return {
    presets: [...presets, { id, name: trimmedName, labels: cleanLabels, hints: cleanHints }],
  };
}

/** Removes one saved preset by id, leaving category profiles untouched. */
export function removePreset(presets: readonly SavedPreset[], id: string): SavedPreset[] {
  return presets.filter((item) => item.id !== id);
}
