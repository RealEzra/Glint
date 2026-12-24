import { useLayoutEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

const TOOLBAR_HEIGHT = 56;

interface VirtualRowsProps {
  count: number;
  rowHeight: number;
  renderRow: (index: number) => React.ReactNode;
  /** Gives the parent a way to find the row under the pointer. */
  indexAtRef?: React.RefObject<((clientY: number) => number) | null>;
  /** Gives the parent a way to scroll to a row, below a toolbar that stays in view. */
  jumpRef?: React.RefObject<((index: number) => void) | null>;
}

/** Draws only the rows on screen. Scrolls with the page rather than in a box of its own. */
export function VirtualRows({ count, rowHeight, renderRow, indexAtRef, jumpRef }: VirtualRowsProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [margin, setMargin] = useState(0);

  // The space above the list changes with headers and messages, so measure after every render
  useLayoutEffect(() => {
    const list = listRef.current;
    const viewport = list?.closest<HTMLElement>("[data-radix-scroll-area-viewport]") ?? null;
    if (viewport !== scroller) setScroller(viewport);
    if (!list || !viewport) return;
    const top = Math.round(list.getBoundingClientRect().top - viewport.getBoundingClientRect().top + viewport.scrollTop);
    if (Math.abs(top - margin) > 1) setMargin(top);
  });

  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scroller,
    estimateSize: () => rowHeight,
    overscan: 8,
    scrollMargin: margin,
  });

  // Row height depends on the window width for album grids
  useLayoutEffect(() => virtualizer.measure(), [rowHeight, virtualizer]);

  if (indexAtRef) {
    indexAtRef.current = (clientY) => {
      const top = listRef.current?.getBoundingClientRect().top ?? 0;
      return Math.max(0, Math.min(count - 1, Math.floor((clientY - top) / rowHeight)));
    };
  }

  if (jumpRef) jumpRef.current = (index) => scroller?.scrollTo({ top: margin + index * rowHeight - TOOLBAR_HEIGHT });

  return (
    <div ref={listRef} className="relative w-full" style={{ height: count * rowHeight }}>
      {virtualizer.getVirtualItems().map((item) => (
        <div
          key={item.key}
          className="absolute inset-x-0 top-0"
          style={{ height: rowHeight, transform: `translateY(${item.start - margin}px)` }}
        >
          {renderRow(item.index)}
        </div>
      ))}
    </div>
  );
}
