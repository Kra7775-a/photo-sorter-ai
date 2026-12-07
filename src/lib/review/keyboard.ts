const ARROW_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

/**
 * Moves focus between visible review rows. Form controls and dialogs keep their
 * own arrow-key behavior; Enter and Space stay native button actions.
 */
export function moveReviewFocus(event: KeyboardEvent): void {
  if (!ARROW_KEYS.has(event.key) || event.altKey || event.ctrlKey || event.metaKey) {
    return;
  }

  const target = event.target;
  if (!(target instanceof Element) || target.closest("input, select, textarea, [role='dialog']")) {
    return;
  }

  const rows = [...document.querySelectorAll<HTMLElement>("[data-review-row]")].filter(
    (row) => row.getClientRects().length > 0,
  );
  const current = target.closest<HTMLElement>("[data-review-row]");
  if (current === null) {
    return;
  }
  const index = rows.indexOf(current);
  if (index === -1) {
    return;
  }

  const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
  // A grid row is the set of visible buttons sharing the focused button's top.
  const columns = vertical
    ? rows.filter((row) => row.offsetTop === current.offsetTop).length || 1
    : 1;
  const backwards = event.key === "ArrowLeft" || event.key === "ArrowUp";
  const next = Math.min(Math.max(index + (backwards ? -columns : columns), 0), rows.length - 1);
  const destination = rows[next];

  if (destination !== current) {
    destination.focus();
    event.preventDefault();
  }
}
