import { type PointerEvent, useRef } from "react";
import { ChevronDown } from "lucide-react";
import { useMet } from "@/components/party/Met";
import { sliderSteps } from "@/components/studio/Knob";
import { Screen } from "@/components/studio/Screen";
import { useSoundControls } from "@/components/studio/useSoundControls";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { EQUALIZER_BANDS, EQUALIZER_PRESETS, equalizerDb, FLAT, MAX_BAND_DB } from "@/lib/local/sound";
import { isSmile } from "@/lib/party/surprises";
import { clamp, hertzToPart, partToHertz, readSpectrum, SILENCE_DB } from "@/lib/studio/dsp";
import { ink, tint } from "@/lib/studio/ink";
import { currentBands, currentSampleRate, currentSpectrum, useStudioSound } from "@/lib/studio/sound";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";

const STEPS = 420;
const BOTTOM_DB = -78;
const TOP_DB = -6;
/** Music gets quieter towards the highs. This tilts it back, so a balanced song looks level. */
const TILT = 3;
const FALL = 34;
const HOLD_SECONDS = 1.1;
/** The plot is a little higher than the strongest boost, so the points stay on it. */
const PLOT_DB = 15;

const tilts = Float32Array.from({ length: STEPS }, (_, i) => Math.log2(partToHertz((i + 0.5) / STEPS) / 1000) * TILT);
const GRID: [number, string][] = [[50, "50"], [100, "100"], [200, ""], [500, "500"], [1000, "1k"], [2000, "2k"], [5000, "5k"], [10_000, "10k"]];
const hertzLabel = (hertz: number) => (hertz < 1000 ? `${hertz} Hz` : `${hertz / 1000} kHz`);
const dbLabel = (db: number) => `${db > 0 ? "+" : db < 0 ? "−" : ""}${Math.abs(db)} dB`;

export function SpectrumTool() {
  const onlyBands = useStudioSound((s) => s.hears === "bands");
  const controls = useSoundControls();
  const plot = useRef({
    raw: new Float32Array(STEPS),
    level: new Float32Array(STEPS).fill(SILENCE_DB),
    peak: new Float32Array(STEPS).fill(SILENCE_DB),
    held: new Float32Array(STEPS),
    bars: new Array<number>(16).fill(0),
  });

  return (
    <div className="flex h-full flex-col gap-3">
      <Screen
        label="Spectrum of the sound, from low to high"
        className="min-h-64 flex-1 sm:min-h-72"
        paint={(ctx, width, height, seconds) => {
          ctx.clearRect(0, 0, width, height);
          if (onlyBands) paintBands(ctx, width, height, plot.current.bars);
          else paintSpectrum(ctx, width, height, seconds, plot.current);
        }}
      >
        {controls && !onlyBands && <EqualizerCurve />}
      </Screen>
      {controls && !onlyBands && <EqualizerRow />}
    </div>
  );
}

function paintSpectrum(ctx: CanvasRenderingContext2D, width: number, height: number, seconds: number, plot: { raw: Float32Array; level: Float32Array; peak: Float32Array; held: Float32Array }) {
  const { raw, level, peak, held } = plot;
  const bottom = height - 18;
  readSpectrum(currentSpectrum(), currentSampleRate(), raw);
  for (let i = 0; i < STEPS; i++) {
    const db = Math.max(SILENCE_DB, raw[i] + tilts[i]);
    level[i] = db > level[i] ? level[i] + (db - level[i]) * Math.min(1, seconds * 40) : Math.max(db, level[i] - FALL * seconds);
    if (level[i] >= peak[i]) {
      peak[i] = level[i];
      held[i] = HOLD_SECONDS;
    } else if ((held[i] -= seconds) < 0) peak[i] = Math.max(level[i], peak[i] - 22 * seconds);
  }

  ctx.font = "500 9px ui-monospace, monospace";
  ctx.textAlign = "center";
  for (const [hertz, name] of GRID) {
    const x = hertzToPart(hertz) * width;
    ctx.fillStyle = tint(ink.bright, 0.09);
    ctx.fillRect(x, 0, 1, bottom);
    ctx.fillStyle = tint(ink.bright, 0.5);
    if (name && (width > 480 || name !== "50")) ctx.fillText(name, x, height - 6);
  }
  ctx.fillStyle = tint(ink.bright, 0.07);
  for (let db = TOP_DB - 12; db > BOTTOM_DB; db -= 12) ctx.fillRect(0, y(db), width, 1);

  function y(db: number) {
    return bottom - clamp((db - BOTTOM_DB) / (TOP_DB - BOTTOM_DB), 0, 1) * (bottom - 6);
  }
  const line = (values: Float32Array) => {
    ctx.beginPath();
    for (let i = 0; i < STEPS; i++) ctx.lineTo(((i + 0.5) / STEPS) * width, y(values[i]));
  };
  line(level);
  ctx.strokeStyle = tint(ink.glow);
  ctx.lineWidth = 1.75;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.lineTo(width, bottom);
  ctx.lineTo(0, bottom);
  const fill = ctx.createLinearGradient(0, 0, 0, bottom);
  fill.addColorStop(0, tint(ink.glow, 0.75));
  fill.addColorStop(1, tint(ink.glow, 0.06));
  ctx.fillStyle = fill;
  ctx.fill();
  line(peak);
  ctx.strokeStyle = tint(ink.bright, 0.45);
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Android only tells how loud 16 parts of the sound are. */
function paintBands(ctx: CanvasRenderingContext2D, width: number, height: number, bars: number[]) {
  const bands = currentBands();
  const gap = 4;
  const wide = (width - 24 - gap * 15) / 16;
  for (let i = 0; i < 16; i++) {
    bars[i] += ((bands[i] ?? 0) - bars[i]) * 0.35;
    const tall = Math.max(2, bars[i] * (height - 36));
    ctx.fillStyle = tint(ink.glow, 0.25 + bars[i] * 0.75);
    ctx.fillRect(12 + i * (wide + gap), height - 22 - tall, wide, tall);
  }
  ctx.font = "500 9px ui-monospace, monospace";
  ctx.fillStyle = tint(ink.bright, 0.5);
  ctx.textAlign = "left";
  ctx.fillText("LOW", 12, height - 8);
  ctx.textAlign = "right";
  ctx.fillText("HIGH", width - 12, height - 8);
}

const CURVE = Array.from({ length: 121 }, (_, i) => i / 120);

/** The equalizer over the spectrum, with a point for each band to drag up or down. */
function EqualizerCurve() {
  const on = useAppStore((s) => s.equalizerOn);
  const gains = useAppStore((s) => s.equalizerGains);
  const smiles = useAppStore((s) => s.surprises && s.equalizerOn && isSmile(s.equalizerGains));
  useMet("smile", smiles);
  const box = useRef<HTMLDivElement>(null);
  const top = (db: number) => 50 - (db / PLOT_DB) * 50;
  const line = CURVE.map((part, i) => `${i ? "L" : "M"}${(part * 100).toFixed(2)} ${top(equalizerDb(gains, partToHertz(part))).toFixed(2)}`).join("");

  const setBand = (band: number, db: number) => {
    const app = useAppStore.getState();
    const next = clamp(Math.round(db * 2) / 2, -MAX_BAND_DB, MAX_BAND_DB);
    if (next !== app.equalizerGains[band]) app.setEqualizerGains(app.equalizerGains.map((old, i) => (i === band ? next : old)));
    // Moving a point without hearing anything would be odd
    if (!app.equalizerOn) app.setEqualizerOn(true);
  };
  const drag = (band: number) => (e: PointerEvent<HTMLElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const { top: from, height } = box.current!.getBoundingClientRect();
    setBand(band, (0.5 - (e.clientY - from) / height) * 2 * PLOT_DB);
  };

  return (
    <div ref={box} className={cn("studio-eq", !on && "studio-eq-off")}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <line x1="0" x2="100" y1="50" y2="50" />
        <path className="studio-eq-fill" d={`${line}L100 50L0 50Z`} />
        <path className="studio-eq-line" d={line} />
      </svg>
      {smiles && <div aria-hidden className="studio-eq-eyes" style={{ left: `${hertzToPart(EQUALIZER_BANDS[gains.indexOf(Math.min(...gains))]) * 100}%` }}><i /><i /></div>}
      {EQUALIZER_BANDS.map((hertz, i) => (
        <div
          key={hertz}
          role="slider"
          tabIndex={0}
          aria-label={`Equalizer, ${hertzLabel(hertz)}`}
          aria-orientation="vertical"
          aria-valuemin={-MAX_BAND_DB}
          aria-valuemax={MAX_BAND_DB}
          aria-valuenow={gains[i]}
          aria-valuetext={dbLabel(gains[i])}
          className="studio-eq-point"
          style={{ left: `${hertzToPart(hertz) * 100}%`, top: `${top(gains[i])}%` }}
          onPointerDown={(e) => {
            if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={drag(i)}
          onDoubleClick={() => setBand(i, 0)}
          onKeyDown={(e) => {
            const steps = sliderSteps(e);
            if (steps !== null) setBand(i, Number.isFinite(steps) ? gains[i] + steps : steps > 0 ? MAX_BAND_DB : -MAX_BAND_DB);
          }}
        >
          <i />
          <span aria-hidden>{hertzLabel(hertz)}<br />{dbLabel(gains[i])}</span>
        </div>
      ))}
    </div>
  );
}

function EqualizerRow() {
  const on = useAppStore((s) => s.equalizerOn);
  const gains = useAppStore((s) => s.equalizerGains);
  const preset = EQUALIZER_PRESETS.find((p) => p.gains.every((db, i) => db === gains[i]));
  const { setEqualizerOn, setEqualizerGains } = useAppStore.getState();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <label className="flex cursor-pointer items-center gap-2.5">
        <Switch aria-label="Equalizer" checked={on} onCheckedChange={setEqualizerOn} />
        <span className="studio-engraved">Equalizer</span>
      </label>
      <p className="hidden text-xs text-muted-foreground md:block">Drag the points. Double-click one to put it back.</p>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="studio-key" aria-label={`Equalizer preset: ${preset?.label ?? "Your own"}`}>{preset?.label ?? "Your own"} <ChevronDown aria-hidden /></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup
            value={preset?.id ?? ""}
            onValueChange={(id) => {
              setEqualizerGains(EQUALIZER_PRESETS.find((p) => p.id === id)?.gains ?? FLAT);
              setEqualizerOn(true);
            }}
          >
            {EQUALIZER_PRESETS.map((p) => <DropdownMenuRadioItem key={p.id} value={p.id}>{p.label}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
