import { type CSSProperties, useEffect, useRef } from "react";
import {
  subscribeAudioFrame,
  useAudioVisualizerStore,
} from "@/lib/audio/systemAudioVisualizer";
import { cn } from "@/lib/utils";
import { usePlayerStore } from "@/store/playerStore";

interface EqualizerBarsProps {
  playing?: boolean;
  bars?: number;
  className?: string;
}

export function EqualizerBars({ playing, bars = 4, className }: EqualizerBarsProps) {
  const isStorePlaying = usePlayerStore((s) => s.isPlaying);
  const volumePercent = usePlayerStore((s) => s.volumePercent);
  const visualizerActive = useAudioVisualizerStore((s) => s.active);
  const barRefs = useRef<(HTMLSpanElement | null)[]>([]);

  const active = playing ?? isStorePlaying;
  const volScale = volumePercent === 0 ? 0.25 : 0.45 + (volumePercent / 100) * 0.55;

  useEffect(() => {
    if (!visualizerActive) return;
    return subscribeAudioFrame((frame) => {
      const totalBands = frame.bands.length;
      for (let i = 0; i < bars; i++) {
        const el = barRefs.current[i];
        if (!el) continue;
        // Map bar index evenly across the lower-to-upper audible bands
        const bandIdx = Math.min(
          totalBands - 1,
          Math.floor((i / Math.max(1, bars)) * (totalBands - 2))
        );
        const level = Math.max(0.12, frame.bands[bandIdx] ?? 0);
        el.style.transform = `scaleY(${level.toFixed(3)})`;
      }
    });
  }, [visualizerActive, bars]);

  const durations = ["680ms", "520ms", "840ms", "600ms", "760ms"];
  const delays = ["0ms", "-220ms", "-440ms", "-120ms", "-340ms"];

  return (
    <span
      aria-hidden
      className={cn("inline-flex items-end gap-[2px] h-3.5", className)}
      style={{ "--eq-scale": volScale.toFixed(2) } as CSSProperties}
    >
      {Array.from({ length: bars }).map((_, idx) => (
        <span
          key={idx}
          ref={(el) => {
            barRefs.current[idx] = el;
          }}
          className={cn(
            "w-[2.5px] rounded-full bg-primary origin-bottom transition-opacity",
            visualizerActive
              ? "h-full transition-transform duration-75 ease-out will-change-transform"
              : active
              ? "eq-bar-active"
              : "h-[3px] opacity-40"
          )}
          style={
            visualizerActive
              ? { transform: "scaleY(0.14)" }
              : {
                  animationDuration: durations[idx % durations.length],
                  animationDelay: delays[idx % delays.length],
                }
          }
        />
      ))}
    </span>
  );
}
