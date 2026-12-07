import type { ReviewItem } from "./types";

export const SUGGESTION_THRESHOLD = 0.5;

/**
 * Ids the bulk action may accept. Assigning a candidate to an unresolved item
 * records no correction, because the effective category is already the
 * candidate (`from === to`).
 */
export function suggestibleIds(
  items: readonly ReviewItem[],
  threshold = SUGGESTION_THRESHOLD,
): string[] {
  return items
    .filter(
      (item) => item.category === null && Number.isFinite(item.score) && item.score >= threshold,
    )
    .map((item) => item.id);
}
