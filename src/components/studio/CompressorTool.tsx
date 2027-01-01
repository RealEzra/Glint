import { type PointerEvent, useRef } from "react";
import { Dial, type Mark, setNeedle } from "@/components/studio/Dial";
import { Knob, sliderSteps } from "@/components/studio/Knob";
import { useFrames } from "@/components/studio/Screen";
import { Switch } from "@/components/ui/switch";
import { type CompressorSettings, DEFAULT_COMPRESSOR } from "@/lib/local/effects";
import { curveDb, ownMakeupDb, ratioFor } from "@/lib/studio/compressor";
import { clamp, vuPart } from "@/lib/studio/dsp";
import { gainReduction } from "@/lib/studio/sound";
import { useEffectsStore } from "@/store/effectsStore";

const LOWEST = -60;
const MAX_RATIO = 20;
const REDUCTION_MARKS: Mark[] = [{ at: 3, text: "0" }, { at: 1 }, { at: 0, text: "3" }, { at: -2, text: "5" }, { at: -4, text: "7" }, { at: -7, text: "10" }, { at: -17, text: "20" }];

const PRESETS: { name: string; set: Omit<CompressorSettings, "on"> }[] = [
  { name: "Gentle", set: { threshold: -22, ratio: 2, knee: 18, attack: 0.02, release: 0.25, makeup: 0 } },
  { name: "Punchy", set: { threshold: -26, ratio: 4, knee: 6, attack: 0.03, release: 0.1, makeup: 0 } },
  { name: "Late night", set: { threshold: -40, ratio: 6, knee: 20, attack: 0.005, release: 0.35, makeup: 0 } },
];

const left = (db: number) => ((db - LOWEST) / -LOWEST) * 100;
const top = (db: number) => 100 - left(db);
const ms = (seconds: number) => `${Math.round(seconds * 1000)} ms`;
const shownDb = (db: number) => `${db > 0 ? "+" : db < 0 ? "−" : ""}${Math.abs(db)} dB`;

export function CompressorTool() {
  const settings = useEffectsStore((s) => s.effects.compressor);
  const { threshold, ratio, knee, attack, release, makeup, on } = settings;
  const box = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLElement>(null);
  const needle = useRef<SVGGElement>(null);
  const shownReduction = useRef(0);

  // Turning a knob without hearing anything would be odd, so changing something turns it on
  const change = (patch: Partial<CompressorSettings>) => {
    const { effects, setEffects } = useEffectsStore.getState();
    setEffects({ compressor: { ...effects.compressor, on: true, ...patch } });
  };
  const setThreshold = (db: number) => change({ threshold: clamp(Math.round(db), LOWEST, 0) });
  const setRatio = (value: number) => change({ ratio: clamp(value < 4 ? Math.round(value * 10) / 10 : Math.round(value * 2) / 2, 1, MAX_RATIO) });

  useFrames(box, (_now, seconds) => {
    const reduction = Math.min(0, gainReduction());
    shownReduction.current += (reduction - shownReduction.current) * Math.min(1, seconds * 14);
    const gr = shownReduction.current;
    setNeedle(needle.current, vuPart(gr + 3));
    if (!dot.current) return;
    // The spot on the curve that takes away this much
    let db = 0;
    while (db > LOWEST && curveDb(db, settings) - db < gr) db -= 0.25;
    dot.current.style.opacity = gr < -0.3 ? "1" : "0";
    dot.current.style.transform = `translate(${left(db)}%, ${top(curveDb(db, settings))}%)`;
  });

  const curve = Array.from({ length: 61 }, (_, i) => {
    const db = LOWEST + i;
    return `${i ? "L" : "M"}${left(db).toFixed(2)} ${top(curveDb(db, settings)).toFixed(2)}`;
  }).join("");
  const loudest = curveDb(0, settings);
  const ownMakeup = Math.round(ownMakeupDb(settings));

  const at = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: LOWEST + ((e.clientX - r.left) / r.width) * -LOWEST, y: ((r.top - e.clientY) / r.height) * -LOWEST };
  };
  const dragging = (move: (spot: { x: number; y: number }) => void) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) move(at(e));
    },
  });

  return (
    <div className="studio-compressor">
      <div ref={box} className={`studio-screen studio-curve ${on ? "" : "studio-curve-off"}`}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {[-48, -36, -24, -12].map((db) => (
            <g key={db}><line x1={left(db)} x2={left(db)} y1="0" y2="100" /><line x1="0" x2="100" y1={top(db)} y2={top(db)} /></g>
          ))}
          <line className="studio-curve-plain" x1="0" y1="100" x2="100" y2="0" />
          <line className="studio-curve-from" x1={left(threshold)} x2={left(threshold)} y1="0" y2="100" />
          <path className="studio-curve-fill" d={`${curve}L100 0L0 100Z`} />
          <path className="studio-curve-line" d={curve} />
        </svg>
        <i ref={dot} aria-hidden className="studio-curve-dot" />
        <div
          role="slider" tabIndex={0} aria-label="Threshold" aria-valuemin={LOWEST} aria-valuemax={0} aria-valuenow={threshold} aria-valuetext={shownDb(threshold)}
          className="studio-grip cursor-ew-resize"
          style={{ left: `${left(threshold)}%`, top: `${top(curveDb(threshold, settings))}%` }}
          {...dragging(({ x }) => setThreshold(x))}
          onDoubleClick={() => setThreshold(DEFAULT_COMPRESSOR.threshold)}
          onKeyDown={(e) => {
            const steps = sliderSteps(e);
            if (steps !== null) setThreshold(threshold + steps);
          }}
        ><i /></div>
        <div
          role="slider" tabIndex={0} aria-label="Ratio" aria-orientation="vertical" aria-valuemin={1} aria-valuemax={MAX_RATIO} aria-valuenow={ratio} aria-valuetext={`${ratio} to 1`}
          className="studio-grip studio-grip-end cursor-ns-resize"
          style={{ left: "100%", top: `${top(loudest)}%` }}
          {...dragging(({ y }) => setRatio(ratioFor(y, settings)))}
          onDoubleClick={() => setRatio(DEFAULT_COMPRESSOR.ratio)}
          onKeyDown={(e) => {
            const steps = sliderSteps(e);
            if (steps !== null) setRatio(Number.isFinite(steps) ? ratio + steps * (ratio + steps * 0.1 <= 4 ? 0.1 : 0.5) : steps > 0 ? MAX_RATIO : 1);
          }}
        ><i /></div>
        <p className="studio-screen-note absolute left-2.5 top-2">{shownDb(threshold)} · {ratio}:1</p>
        <p className="studio-screen-note absolute bottom-1.5 right-2.5">quiet → loud</p>
      </div>
      <div className="studio-compressor-side">
        <div className="flex items-center gap-3">
          <div className="w-44 shrink-0 max-[24rem]:w-36">
            <Dial label="Gain reduction, how much quieter the compressor makes loud parts" name="GAIN REDUCTION" needle={needle} marks={REDUCTION_MARKS} redFrom={null} />
          </div>
          <label className="flex cursor-pointer flex-col items-center gap-2">
            <Switch aria-label="Compressor" checked={on} onCheckedChange={(value) => change({ on: value })} />
            <span className="studio-engraved">{on ? "On" : "Off"}</span>
          </label>
        </div>
        <div className="grid grid-cols-4 gap-2">
          <Knob label="Attack" value={attack} shown={ms(attack)} min={0.001} max={0.5} step={0.001} usual={DEFAULT_COMPRESSOR.attack} multiply onChange={(v) => change({ attack: v })} />
          <Knob label="Release" value={release} shown={ms(release)} min={0.02} max={1} step={0.005} usual={DEFAULT_COMPRESSOR.release} multiply onChange={(v) => change({ release: v })} />
          <Knob label="Knee" value={knee} shown={`${knee} dB`} min={0} max={40} step={1} usual={DEFAULT_COMPRESSOR.knee} onChange={(v) => change({ knee: v })} />
          <Knob label="Makeup" value={makeup} shown={shownDb(makeup)} min={0} max={18} step={0.5} usual={0} onChange={(v) => change({ makeup: v })} />
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Compressor presets">
          {PRESETS.map(({ name, set }) => (
            <button key={name} type="button" className="studio-key" aria-pressed={on && Object.entries(set).every(([k, v]) => settings[k as keyof CompressorSettings] === v)} onClick={() => change(set)}>{name}</button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Loud parts get quieter{ownMakeup > 0 ? `, then everything is turned up by about ${ownMakeup} dB by itself. Makeup adds to that.` : ". Makeup turns everything up."}
        </p>
      </div>
    </div>
  );
}
