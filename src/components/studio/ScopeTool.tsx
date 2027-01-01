import { useRef } from "react";
import { Segmented } from "@/components/settings/controls";
import { type Paint, Screen } from "@/components/studio/Screen";
import { findTrigger } from "@/lib/studio/dsp";
import { ink, tint } from "@/lib/studio/ink";
import { currentSampleRate, latestSamples } from "@/lib/studio/sound";
import { useStudioStore } from "@/lib/studio/studioStore";
import { type ScopeView, SWEEPS_MS } from "@/lib/studio/tools";

/** How far back the scope looks for a good place to start. */
const SEARCH = 4096;
const MAX_ZOOM = 12;
/** How long the line glows on after the beam has passed. */
const GLOW_SECONDS = 0.09;
const XY_SAMPLES = 4096;

const VIEWS: { id: ScopeView; label: string }[] = [{ id: "wave", label: "Wave" }, { id: "xy", label: "X–Y" }];

function drawZoom(ctx: CanvasRenderingContext2D, width: number, height: number, zoom: number) {
  ctx.font = "500 9px ui-monospace, monospace";
  ctx.fillStyle = tint(ink.bright, 0.5);
  ctx.textAlign = "right";
  ctx.fillText(`×${zoom.toFixed(1)}`, width - 8, height - 7);
}

export function ScopeTool() {
  const view = useStudioStore((s) => s.scopeView);
  const { change } = useStudioStore.getState();
  const sweepMs = useStudioStore((s) => s.sweepMs);
  return (
    <div className="flex h-full flex-col gap-3">
      {view === "xy" ? <Figure /> : <Wave sweepMs={sweepMs} />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented label="View" options={VIEWS} value={view} onChange={(scopeView) => change({ scopeView })} />
        {view === "wave" && (
          <Segmented
            label="Time shown"
            options={SWEEPS_MS.map((v) => ({ id: String(v), label: `${v} ms` }))}
            value={String(sweepMs)}
            onChange={(id) => change({ sweepMs: SWEEPS_MS.find((v) => String(v) === id)! })}
          />
        )}
      </div>
    </div>
  );
}

/** The left side moves the beam sideways and the right one up and down, so chords draw loops and knots. */
function Figure() {
  const zoom = useRef(1);
  const buffers = useRef({ left: new Float32Array(XY_SAMPLES), right: new Float32Array(XY_SAMPLES) });
  const glass = useRef<HTMLCanvasElement | null>(null);

  const paint: Paint = (ctx, width, height, seconds) => {
    const { left, right } = buffers.current;
    latestSamples(left, right);
    let most = 0.01;
    for (let i = 0; i < XY_SAMPLES; i++) most = Math.max(most, Math.abs(left[i]), Math.abs(right[i]));
    const wanted = Math.min(MAX_ZOOM, 0.92 / most);
    zoom.current += (wanted - zoom.current) * Math.min(1, seconds * (wanted < zoom.current ? 25 : 1.2));

    // The glow is kept on a picture of its own, so the lines and the number behind it stay sharp
    const { width: w, height: h } = ctx.canvas;
    glass.current ??= document.createElement("canvas");
    if (glass.current.width !== w || glass.current.height !== h) Object.assign(glass.current, { width: w, height: h });
    const beam = glass.current.getContext("2d")!;
    beam.setTransform(w / width, 0, 0, h / height, 0, 0);
    beam.globalCompositeOperation = "destination-out";
    beam.fillStyle = `rgba(0, 0, 0, ${1 - Math.exp(-seconds / GLOW_SECONDS)})`;
    beam.fillRect(0, 0, width, height);
    beam.globalCompositeOperation = "source-over";

    const size = Math.min(width, height) / 2 - 8;
    const [x, y] = [width / 2, height / 2];
    const count = Math.min(XY_SAMPLES - 1, Math.ceil(seconds * currentSampleRate()));
    beam.beginPath();
    for (let i = XY_SAMPLES - 1 - count; i < XY_SAMPLES; i++) beam.lineTo(x + left[i] * zoom.current * size, y - right[i] * zoom.current * size);
    beam.lineJoin = beam.lineCap = "round";
    beam.strokeStyle = tint(ink.glow, 0.16);
    beam.lineWidth = 5;
    beam.stroke();
    beam.strokeStyle = tint(ink.bright, 0.75);
    beam.lineWidth = 1.1;
    beam.stroke();

    ctx.clearRect(0, 0, width, height);
    for (let i = -4; i <= 4; i++) {
      ctx.fillStyle = tint(ink.bright, i ? 0.08 : 0.2);
      ctx.fillRect(Math.round(x + (i * size) / 4), y - size, 1, size * 2);
      ctx.fillRect(x - size, Math.round(y + (i * size) / 4), size * 2, 1);
    }
    ctx.drawImage(glass.current, 0, 0, width, height);
    drawZoom(ctx, width, height, zoom.current);
  };
  return <Screen label="Oscilloscope, the left side of the sound drawn against the right side" className="min-h-44 flex-1" paint={paint} />;
}

function Wave({ sweepMs }: { sweepMs: number }) {
  const zoom = useRef(1);
  const buffers = useRef<{ left: Float32Array; right: Float32Array; both: Float32Array } | null>(null);

  return (
    <Screen
      label="Oscilloscope, the shape of the sound"
      className="min-h-44 flex-1"
      paint={(ctx, width, height, seconds) => {
        const rate = currentSampleRate();
        const shown = Math.round((sweepMs / 1000) * rate);
        const count = SEARCH + shown;
        if (buffers.current?.left.length !== count) buffers.current = { left: new Float32Array(count), right: new Float32Array(count), both: new Float32Array(count) };
        const { left, right, both } = buffers.current;
        latestSamples(left, right);
        let most = 0;
        for (let i = 0; i < count; i++) {
          both[i] = (left[i] + right[i]) / 2;
          most = Math.max(most, Math.abs(both[i]));
        }
        // Quiet music still fills the screen. It zooms in slowly and out fast, so nothing gets cut off.
        const wanted = Math.min(MAX_ZOOM, 0.85 / Math.max(0.01, most));
        zoom.current += (wanted - zoom.current) * Math.min(1, seconds * (wanted < zoom.current ? 25 : 1.2));

        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = tint(ink.bright, 0.08);
        for (let i = 1; i < 10; i++) ctx.fillRect(Math.round((i * width) / 10), 0, 1, height);
        for (let i = 1; i < 6; i++) ctx.fillRect(0, Math.round((i * height) / 6), width, 1);
        ctx.fillStyle = tint(ink.bright, 0.2);
        ctx.fillRect(0, Math.round(height / 2), width, 1);

        const from = findTrigger(both, SEARCH, rate);
        const middle = height / 2;
        const scale = zoom.current * middle;
        ctx.beginPath();
        // More than two points per pixel can't be seen
        const step = Math.max(1, Math.floor(shown / (width * 2)));
        for (let i = 0; i <= shown; i += step) ctx.lineTo((i / shown) * width, middle - (both[from + i] ?? 0) * scale);
        ctx.lineJoin = "round";
        ctx.strokeStyle = tint(ink.glow, 0.22);
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.strokeStyle = tint(ink.bright, 0.95);
        ctx.lineWidth = 1.5;
        ctx.stroke();

        drawZoom(ctx, width, height, zoom.current);
      }}
    />
  );
}
