import { type KeyboardEvent, useRef } from "react";
import { knobPart, type KnobRange, knobValue } from "@/lib/studio/dsp";

/** Steps for the keys that move a slider: 1 or -1 for arrows, 5 for pages, and the ends. Null for other keys. */
export function sliderSteps(e: KeyboardEvent): number | null {
  const steps: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5, Home: -Infinity, End: Infinity };
  if (e.ctrlKey || e.metaKey || e.altKey || !(e.key in steps)) return null;
  e.preventDefault();
  return steps[e.key];
}

/** Pixels to drag from one end to the other. */
const DRAG_PX = 170;
const SWEEP = 270;

/** While controls on hardware are given out, a click chooses the knob instead of turning it. */
export interface KnobLearn {
  /** What moves it now. */
  shown: string;
  waiting: boolean;
  onPick: () => void;
}

interface KnobProps extends KnobRange {
  label: string;
  /** Read out in place of the label, when several knobs share one. */
  name?: string;
  value: number;
  shown: string;
  /** Double-click goes back to this. */
  usual: number;
  /** Where the knob on the hardware is, from 0 to 1, until it's turned to here. */
  hardware?: number;
  learn?: KnobLearn;
  onChange: (value: number) => void;
}

export function Knob({ label, name = label, value, shown, min, max, step, usual, multiply, hardware, learn, onChange }: KnobProps) {
  const drag = useRef<{ y: number; x: number; part: number } | null>(null);
  const range = { min, max, step, multiply };
  const change = (part: number) => {
    const next = knobValue(part, range);
    if (next !== value) onChange(next);
  };
  const part = knobPart(value, range);

  if (learn) {
    return (
      <div className="studio-knob">
        <span aria-hidden className="studio-engraved">{label}</span>
        <button type="button" className="studio-knob-turn studio-knob-learn" aria-label={`${name}: ${learn.shown}`} aria-pressed={learn.waiting} style={{ "--turn": `${(part - 0.5) * SWEEP}deg` } as React.CSSProperties} onClick={learn.onPick}>
          <span className="studio-knob-cap"><i /></span>
        </button>
        <span aria-hidden className="studio-knob-shown">{learn.shown}</span>
      </div>
    );
  }

  return (
    <div className="studio-knob">
      <span aria-hidden className="studio-engraved">{label}</span>
      <div
        role="slider"
        tabIndex={0}
        aria-label={name}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={shown}
        className="studio-knob-turn"
        style={{ "--turn": `${(part - 0.5) * SWEEP}deg`, "--part": part } as React.CSSProperties}
        onKeyDown={(e) => {
          const steps = sliderSteps(e);
          if (steps === null) return;
          if (!Number.isFinite(steps)) change(steps > 0 ? 1 : 0);
          else if (multiply) change(part + steps / 40);
          else change(knobPart(value + steps * step, range));
        }}
        onDoubleClick={() => onChange(usual)}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, part };
        }}
        onPointerMove={(e) => {
          const from = drag.current;
          if (from) change(from.part + (from.y - e.clientY + (e.clientX - from.x)) / DRAG_PX);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <svg viewBox="0 0 64 64" aria-hidden>
          <circle className="studio-knob-track" cx="32" cy="32" r="28" pathLength="360" strokeDasharray={`${SWEEP} 360`} />
          <circle className="studio-knob-value" cx="32" cy="32" r="28" pathLength="360" strokeDasharray={`${SWEEP * part} 360`} />
          {hardware !== undefined && <circle className="studio-knob-hardware" cx="32" cy="32" r="28" pathLength="360" strokeDasharray="1 359" strokeDashoffset={-SWEEP * hardware} />}
        </svg>
        <span className="studio-knob-cap"><i /></span>
      </div>
      <span aria-hidden className="studio-knob-shown">{shown}</span>
    </div>
  );
}
