import { useState } from "react";

/**
 * Drag handles for lists. Uses pointer events rather than HTML5 drag and drop,
 * which Tauri's file-drop handling blocks on Windows.
 */
export function useDragReorder(indexAt: (clientY: number) => number, onMove: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);

  const handleProps = (index: number) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ from: index, to: index });
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!drag) return;
      const to = indexAt(e.clientY);
      if (to !== drag.to) setDrag({ ...drag, to });
    },
    onPointerUp: () => {
      if (drag && drag.from !== drag.to) onMove(drag.from, drag.to);
      setDrag(null);
    },
    onPointerCancel: () => setDrag(null),
  });

  return {
    handleProps,
    isDragged: (index: number) => drag?.from === index,
    isTarget: (index: number) => drag !== null && drag.to === index && drag.from !== index,
  };
}
