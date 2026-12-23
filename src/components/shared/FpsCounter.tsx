import { useEffect, useState } from "react";
import { type FrameStats, readTopVisualizer } from "@/lib/audio/frameStats";
import { subscribeAudioFrame, useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { useAppStore } from "@/store/appStore";

/** Part of Stats for nerds: how smoothly the visualizer draws. */
export function FpsCounter() {
  const on = useAppStore((s) => s.nerdStats && s.nerdFps && s.ambientMotion && s.backgroundEffect !== "aurora");
  return on ? <Counter /> : null;
}

function Counter() {
  const listening = useAudioVisualizerStore((s) => s.active);
  const [stats, setStats] = useState<FrameStats | null>(null);
  const [audioRate, setAudioRate] = useState(0);

  useEffect(() => {
    let updates = 0;
    let since = performance.now();
    const stop = subscribeAudioFrame(() => updates++);
    const timer = window.setInterval(() => {
      const now = performance.now();
      setStats(readTopVisualizer(now));
      setAudioRate(Math.round((updates * 1000) / (now - since)));
      updates = 0;
      since = now;
    }, 1000);
    return () => {
      stop();
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div
      aria-hidden
      data-fps-counter
      className="pointer-events-none absolute bottom-[calc(var(--safe-bottom)+0.75rem)] left-[calc(var(--safe-left)+0.75rem)] z-30 rounded-lg bg-black/70 px-2.5 py-1.5 font-mono text-xs leading-relaxed text-white tabular-nums"
    >
      <p className="font-bold">{stats ? `${stats.fps} FPS` : "Not drawing"}</p>
      {stats && (
        <>
          <p>Draw {stats.drawMs.toFixed(1)} ms</p>
          <p>Slowest {Math.round(stats.slowestMs)} ms</p>
          <p>{stats.width}×{stats.height}</p>
        </>
      )}
      <p>{listening ? `Audio ${audioRate}/s` : "Audio off"}</p>
    </div>
  );
}
