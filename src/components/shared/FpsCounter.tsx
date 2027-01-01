import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useEstimatedBpm } from "@/lib/audio/beatSync";
import { type FrameStats, readTopVisualizer } from "@/lib/audio/frameStats";
import { subscribeAudioFrame, useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { BACKGROUND_EFFECT_OPTIONS, useAppStore } from "@/store/appStore";

const FRAME_BUDGET_MS = 16.6;

/** Part of Stats for nerds: how smoothly the visualizer draws. */
export function FpsCounter() {
  const on = useAppStore((s) => s.nerdStats && s.nerdFps && s.ambientMotion && s.backgroundEffect !== "aurora");
  return on ? <Counter /> : null;
}

function Counter() {
  const listening = useAudioVisualizerStore((s) => s.active);
  const backgroundEffect = useAppStore((s) => s.backgroundEffect);
  const [expanded, setExpanded] = useState(false);
  const [stats, setStats] = useState<FrameStats | null>(null);

  useEffect(() => {
    const update = () => setStats(readTopVisualizer(performance.now()));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const effectLabel =
    BACKGROUND_EFFECT_OPTIONS.find((opt) => opt.id === backgroundEffect)?.label ?? backgroundEffect;

  const budgetRatio = stats ? Math.min(1, stats.drawMs / FRAME_BUDGET_MS) : 0;
  const budgetBarColor =
    budgetRatio > 0.85 ? "bg-rose-400" : budgetRatio > 0.5 ? "bg-amber-400" : "bg-emerald-400";

  return (
    <div
      data-fps-counter
      className="absolute bottom-[calc(var(--safe-bottom)+0.75rem)] left-[calc(var(--safe-left)+0.75rem)] z-30 flex flex-col items-start gap-1.5 font-mono text-xs text-white tabular-nums"
    >
      {expanded && (
        <div className="w-56 space-y-2 rounded-lg border border-white/15 bg-black/80 p-2.5 shadow-lg backdrop-blur-md">
          <div className="flex items-center justify-between text-[11px] font-semibold tracking-wide text-white/75 uppercase">
            <span>Stats for nerds</span>
            <span className="font-normal normal-case text-white/90">{effectLabel}</span>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-white/65">FPS</span>
              <span className="font-bold">{stats ? `${stats.fps} FPS` : "Not drawing"}</span>
            </div>

            {stats && (
              <>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-white/65">Budget</span>
                    <span>
                      {stats.drawMs.toFixed(1)} / {FRAME_BUDGET_MS} ms
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${budgetBarColor}`}
                      style={{ width: `${Math.round(budgetRatio * 100)}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-white/65">Slowest</span>
                  <span>{Math.round(stats.slowestMs)} ms</span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-white/65">Canvas</span>
                  <span>
                    {stats.width} × {stats.height}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="border-t border-white/10 pt-2">
            {listening ? (
              <LiveAudioTelemetry />
            ) : (
              <p className="text-[11px] text-white/55">Audio loopback off</p>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        aria-expanded={expanded}
        aria-label={expanded ? "Collapse stats for nerds" : "Expand stats for nerds"}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex items-center gap-1.5 rounded-lg bg-black/70 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:bg-black/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
      >
        <span>{stats ? `${stats.fps} FPS` : "Not drawing"}</span>
        {expanded ? <ChevronDown className="size-3.5 text-white/70" /> : <ChevronUp className="size-3.5 text-white/70" />}
      </button>
    </div>
  );
}

/** Mounted only while the panel is expanded and audio capture is active, so collapsed mode has zero audio overhead. */
function LiveAudioTelemetry() {
  const bpm = useEstimatedBpm((s) => s.bpm);
  const [levels, setLevels] = useState({ bass: 0, energy: 0 });

  useEffect(() => {
    let lastUpdate = 0;
    return subscribeAudioFrame((frame) => {
      const now = performance.now();
      if (now - lastUpdate < 80) return;
      lastUpdate = now;
      setLevels({ bass: frame.bass, energy: frame.energy });
    });
  }, []);

  const bassPct = Math.round(levels.bass * 100);
  const energyPct = Math.round(levels.energy * 100);

  return (
    <div className="space-y-1.5 text-[11px]">
      <div className="flex items-center justify-between">
        <span className="text-white/65">BPM</span>
        <span className="font-semibold">{bpm ? `${bpm}` : "Listening…"}</span>
      </div>
      <MeterRow label="Bass" pct={bassPct} colorClass="bg-sky-400" />
      <MeterRow label="Energy" pct={energyPct} colorClass="bg-violet-400" />
    </div>
  );
}

function MeterRow({ label, pct, colorClass }: { label: string; pct: number; colorClass: string }) {
  return (
    <div className="space-y-0.5">
      <div className="flex items-center justify-between">
        <span className="text-white/65">{label}</span>
        <span>{pct}%</span>
      </div>
      <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
        <div
          className={`h-full rounded-full transition-[width] duration-100 ${colorClass}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
