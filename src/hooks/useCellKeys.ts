import { type FocusEvent, type KeyboardEvent, useState } from "react";

/** Where a key leads from one cell of a chart, or null for keys that do nothing there. `right` and `down` are how many cells further those are. */
export function nextCell(key: string, from: number, count: number, right: number, down = 0): number | null {
  const step = { ArrowRight: right, ArrowLeft: -right, ArrowDown: down, ArrowUp: -down }[key];
  const to = key === "Home" ? 0 : key === "End" ? count - 1 : step ? from + step : null;
  if (to === null) return null;
  return to < 0 || to >= count ? from : to;
}

/**
 * Makes a chart with many cells one Tab stop: the arrow keys, Home and End move between the cells.
 * Each cell needs `data-cell` with its number and `tabIndex(number)`, and the element around them `cells`.
 */
export function useCellKeys(count: number, right: number, down?: number, start = 0) {
  const [at, setAt] = useState<number | null>(null);
  // A shorter range can leave the last place outside
  const stop = at !== null && at < count ? at : start;
  const cellOf = (e: { target: EventTarget }) => (e.target as HTMLElement).closest<HTMLElement>("[data-cell]");
  return {
    tabIndex: (cell: number) => (cell === stop ? 0 : -1),
    cells: {
      onFocus: (e: FocusEvent) => {
        const cell = cellOf(e);
        if (cell) setAt(Number(cell.dataset.cell));
      },
      onKeyDown: (e: KeyboardEvent) => {
        const cell = cellOf(e);
        if (!cell || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const to = nextCell(e.key, Number(cell.dataset.cell), count, right, down);
        if (to === null) return;
        e.preventDefault();
        e.currentTarget.querySelector<HTMLElement>(`[data-cell="${to}"]`)?.focus();
      },
    },
  };
}
