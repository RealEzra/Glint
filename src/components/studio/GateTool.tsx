import { type KeyboardEvent, useRef } from "react";
import { ArrowRight, Power } from "lucide-react";
import { Knob } from "@/components/studio/Knob";
import { useFrames } from "@/components/studio/Screen";
import { useDrawing } from "@/components/studio/useDrawing";
import { type Gate, GATE_STEPS, GATES, STEPS_PER_BEAT } from "@/lib/local/gate";
import { useStudioStore } from "@/lib/studio/studioStore";
import { useEffectsStore } from "@/store/effectsStore";
import { usePlayerStore } from "@/store/playerStore";

const STEPS = Array.from({ length: GATE_STEPS }, (_, i) => i);

/** Draws a rhythm that opens and closes the song. */
export function GateTool() {
  const saved = useStudioStore((s) => s.gate);
  const playing = useEffectsStore((s) => s.effects.gate);
  const gate = playing ?? saved;
  const on = playing !== null;
  const strip = useRef<HTMLDivElement>(null);

  const change = (patch: Partial<Gate>, start = true) => {
    const next = { ...gate, ...patch };
    useStudioStore.getState().change({ gate: next });
    if (on || start) useEffectsStore.getState().setEffects({ gate: next });
  };
  const draw = (step: number, lit: boolean) => {
    if (gate.steps[step] === lit && gate.mode === "steps" && on) return;
    change({ mode: "steps", steps: gate.steps.map((s, i) => (i === step ? lit : s)) });
  };
  const { begin, follow } = useDrawing<boolean>(strip, (step, lit) => draw(Number(step.dataset.step), lit));
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, step: number) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    strip.current?.querySelector<HTMLElement>(`[data-step="${(step + by + GATE_STEPS) % GATE_STEPS}"]`)?.focus();
  };

  // The light runs along without drawing everything again
  const shown = useRef<number | null>(null);
  useFrames(strip, () => {
    const step = on ? usePlayerStore.getState().gateStep() : null;
    if (step !== shown.current) {
      const buttons = strip.current!.children;
      if (shown.current !== null) buttons[shown.current]?.removeAttribute("data-now");
      if (step !== null) buttons[step]?.setAttribute("data-now", "");
      shown.current = step;
    }
    return on;
  });

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="studio-screen flex-1 p-3">
        <div ref={strip} role="group" aria-label="Steps of a bar" className="studio-steps" data-pump={gate.mode === "pump" || undefined} data-on={on || undefined} onPointerMove={follow}>
          {STEPS.map((i) => (
            <button
              key={i}
              type="button"
              data-step={i}
              data-beat={i % STEPS_PER_BEAT === 0 || undefined}
              aria-pressed={gate.steps[i]}
              aria-label={`Step ${i + 1}`}
              tabIndex={i === 0 ? 0 : -1}
              onPointerDown={(e) => begin(e, gate.mode === "pump" ? true : !gate.steps[i])}
              onClick={(e) => e.detail === 0 && draw(i, !gate.steps[i])}
              onKeyDown={(e) => onKeyDown(e, i)}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-56 flex-wrap gap-2">
          <button type="button" className="studio-key" aria-pressed={on} onClick={() => useEffectsStore.getState().setEffects({ gate: on ? null : gate })}><Power aria-hidden /> {on ? "On" : "Off"}</button>
          {GATES.map(({ id, label, steps }) => (
            <button key={id} type="button" className="studio-key" aria-pressed={on && gate.mode === "steps" && steps.every((s, i) => s === gate.steps[i])} onClick={() => change({ mode: "steps", steps })}>{label}</button>
          ))}
          <button type="button" className="studio-key" aria-pressed={on && gate.mode === "pump"} title="Dips on every beat, as if a kick drum pushed the song down" onClick={() => change({ mode: "pump" })}>Pump</button>
          <button type="button" className="studio-key" title="Glint can't hear where a bar begins. Press until it fits." disabled={gate.mode === "pump"} onClick={() => change({ from: (gate.from + 1) % 4 }, false)}><ArrowRight aria-hidden /> Move a beat</button>
        </div>
        <Knob label="Depth" value={Math.round(gate.depth * 100)} shown={`${Math.round(gate.depth * 100)}%`} min={0} max={100} step={1} usual={100} onChange={(value) => change({ depth: value / 100 }, false)} />
      </div>
    </div>
  );
}
