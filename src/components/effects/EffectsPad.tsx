import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { filterText, snapFilter } from "@/lib/effects/controls";
import { useEffectPrefs } from "@/lib/effects/prefs";
import { useMusicPulse } from "@/hooks/useMusicPulse";
import type { Effects } from "@/lib/local/effects";
import { useEffectsStore } from "@/store/effectsStore";

/** Room around the dot, in pixels. Keep in step with .fx-pad-dot. */
const EDGE = 18;
const KEY_STEP = 0.08;
const KEYS: Record<string, [x: number, y: number]> = {
  ArrowLeft: [-KEY_STEP, 0], ArrowRight: [KEY_STEP, 0], ArrowUp: [0, KEY_STEP], ArrowDown: [0, -KEY_STEP],
};
const clamp = (value: number, min: number) => Math.min(1, Math.max(min, value));

/** Two effects under one finger: sideways is the filter, up is echo or reverb. */
export function EffectsPad() {
  const padUp = useEffectPrefs((s) => s.padUp);
  const keeps = useEffectPrefs((s) => s.padKeeps);
  const filter = useEffectsStore((s) => s.effects.filter);
  const up = useEffectsStore((s) => s.effects[padUp]);
  const [touched, setTouched] = useState(false);
  const pad = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLSpanElement>(null);
  useMusicPulse(dot);
  /** What was on before touching the pad. */
  const before = useRef<Partial<Effects> | null>(null);
  const at = useRef({ x: 0, y: 0 });
  const keysDown = useRef(new Set<string>());

  const start = () => {
    if (before.current) return;
    before.current = { filter, [padUp]: up };
    at.current = { x: filter, y: up };
    setTouched(true);
  };
  const move = (x: number, y: number) => {
    at.current = { x: clamp(x, -1), y: clamp(y, 0) };
    useEffectsStore.getState().setEffects({ filter: snapFilter(at.current.x), [padUp]: Math.round(at.current.y * 100) / 100 });
  };
  const end = () => {
    const back = before.current;
    before.current = null;
    keysDown.current.clear();
    if (!back) return;
    setTouched(false);
    if (!useEffectPrefs.getState().padKeeps) useEffectsStore.getState().setEffects(back);
  };
  const endRef = useRef(end);
  useEffect(() => {
    const letGo = () => endRef.current();
    window.addEventListener("blur", letGo);
    return () => {
      window.removeEventListener("blur", letGo);
      letGo();
    };
  }, []);

  const follow = (e: PointerEvent) => {
    const box = pad.current!.getBoundingClientRect();
    const x = (e.clientX - box.left - EDGE) / (box.width - EDGE * 2);
    const y = (e.clientY - box.top - EDGE) / (box.height - EDGE * 2);
    move(x * 2 - 1, 1 - y);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      end();
      useEffectsStore.getState().setEffects({ filter: 0, [padUp]: 0 });
    } else if (KEYS[e.key]) {
      start();
      keysDown.current.add(e.key);
      const [x, y] = KEYS[e.key];
      move(at.current.x + x, at.current.y + y);
    } else return;
    e.preventDefault();
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (keysDown.current.delete(e.key) && keysDown.current.size === 0) end();
  };

  const name = padUp === "echo" ? "Echo" : "Reverb";
  return (
    <div
      ref={pad}
      role="slider"
      tabIndex={0}
      aria-roledescription="pad"
      aria-label={`Filter and ${name.toLowerCase()}. Hold the arrow keys`}
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={Math.round(filter * 100)}
      aria-valuetext={`Filter: ${filterText(filter)}. ${name}: ${Math.round(up * 100)}%`}
      className="fx-pad"
      data-touched={touched}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start();
        follow(e);
      }}
      onPointerMove={(e) => before.current && keysDown.current.size === 0 && follow(e)}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={end}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span aria-hidden className="fx-pad-grid" />
      <span aria-hidden className="fx-pad-word fx-pad-up">{name}</span>
      <span aria-hidden className="fx-pad-word fx-pad-left">Less treble</span>
      <span aria-hidden className="fx-pad-word fx-pad-right">Less bass</span>
      {/* As large as the way the dot can go, so percentages move it */}
      <span aria-hidden className="fx-pad-way" style={{ transform: `translate(${(filter * 50).toFixed(1)}%, ${(-up * 100).toFixed(1)}%)` }}>
        <span ref={dot} className="fx-pad-dot" data-on={filter !== 0 || up > 0} data-keeps={keeps} />
      </span>
    </div>
  );
}
