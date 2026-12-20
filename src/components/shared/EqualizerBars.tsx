import type { CSSProperties } from "react";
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
  const active = playing ?? isStorePlaying;
  const volScale = volumePercent === 0 ? 0.25 : 0.45 + (volumePercent / 100) * 0.55;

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
          className={cn(
            "w-[2.5px] rounded-full bg-primary origin-bottom transition-opacity",
            active ? "eq-bar-active" : "h-[3px] opacity-40"
          )}
          style={{
            animationDuration: durations[idx % durations.length],
            animationDelay: delays[idx % delays.length],
          }}
        />
      ))}
    </span>
  );
}
