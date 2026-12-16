export const LABELS_STORAGE_KEY = "photo-sorter-labels";

export const sanitizeLabels = (text: string): string[] =>
  [...new Set(text.split("\n").map((line) => line.trim()))].filter(Boolean);

export function readStoredLabels(
  storage: Pick<Storage, "getItem">,
  fallback: readonly string[],
): string[] {
  const labels = sanitizeLabels(storage.getItem(LABELS_STORAGE_KEY) ?? "");

  return labels.length > 0 ? labels : [...fallback];
}
