import { type KeyboardEvent, type PointerEvent, useEffect, useRef } from "react";
import { filterText, snapFilter, stepFilter } from "@/lib/effects/controls";
import { createVolumeWheel } from "@/lib/volumeWheel";
import { useEffectsStore } from "@/store/effectsStore";

/** Pixels from the middle to one end. */
const TRAVEL = 130;
const STEPS: Record<string, number> = {
  ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05, PageUp: 0.2, PageDown: -0.2, Home: -2, End: 2,
};
/** Half of a turn from one end to the other, in degrees. */
const TURN = 135;
const RADIUS = 84;

/** Part of the ring, from the top to one end. */
function arc(side: -1 | 1): string {
  const angle = (TURN * Math.PI) / 180;
  const x = 100 + side * RADIUS * Math.sin(angle);
  const y = 100 - RADIUS * Math.cos(angle);
  return `M100 ${100 - RADIUS} A${RADIUS} ${RADIUS} 0 0 ${side > 0 ? 1 : 0} ${x.toFixed(2)} ${y.toFixed(2)}`;
}

const setFilter = (filter: number) => useEffectsStore.getState().setEffects({ filter });

/** The filter of a DJ mixer: left takes away the highs, right takes away the lows. */
export function FilterKnob() {
  const filter = useEffectsStore((s) => s.effects.filter);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; from: number } | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const steps = createVolumeWheel();
    // React's own wheel events can't keep the panel from scrolling
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const by = steps(e);
      if (by) setFilter(stepFilter(useEffectsStore.getState().effects.filter, by * 0.015));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, from: filter };
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!drag.current) return;
    const { x, y, from } = drag.current;
    const moved = e.clientX - x - (e.clientY - y);
    if (moved) setFilter(snapFilter(from + moved / TRAVEL));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Delete" || e.key === "Backspace") setFilter(0);
    else if (e.key === "Home" || e.key === "End") setFilter(Math.sign(STEPS[e.key]));
    else if (STEPS[e.key]) setFilter(stepFilter(filter, STEPS[e.key]));
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label="Filter"
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={Math.round(filter * 100)}
      aria-valuetext={filterText(filter)}
      title="Drag, scroll or use the arrow keys. Double-click to turn it off."
      className="fx-knob"
      data-on={filter !== 0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drag.current = null)}
      onLostPointerCapture={() => (drag.current = null)}
      onDoubleClick={() => setFilter(0)}
      onKeyDown={onKeyDown}
    >
      <svg viewBox="0 0 200 200" aria-hidden className="fx-knob-ring">
        {([-1, 1] as const).map((side) => (
          <g key={side}>
            <path d={arc(side)} className="fx-knob-track" />
            {filter * side > 0 && (
              <path d={arc(side)} pathLength={1} strokeDasharray={`${Math.abs(filter)} 2`} className="fx-knob-value" />
            )}
          </g>
        ))}
        {Array.from({ length: 11 }, (_, i) => (
          <line key={i} x1="100" x2="100" y1="2" y2={i === 5 ? 11 : 7} transform={`rotate(${(i - 5) * (TURN / 5)} 100 100)`} className="fx-knob-tick" data-middle={i === 5} />
        ))}
      </svg>
      {/* The light stays where it is while the cap turns */}
      <div aria-hidden className="fx-cap">
        <div className="fx-cap-turn" style={{ transform: `rotate(${filter * TURN}deg)` }}>
          <span className="fx-cap-mark" />
        </div>
      </div>
    </div>
  );
}
