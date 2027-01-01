import { SeekBar } from "@/components/player/SeekBar";
import { cn, formatDuration, formatLength } from "@/lib/utils";
import { usePlayerStore } from "@/store/playerStore";

/** The seek bar with its times. On its own, so the player around it doesn't render each second. */
export function SeekRow({ inline = false, className, timeClassName }: { inline?: boolean; className?: string; timeClassName?: string }) {
  const progressMs = usePlayerStore((s) => s.progressMs);
  const durationMs = usePlayerStore((s) => s.track?.durationMs);
  const times = cn("text-xs tabular-nums text-foreground/70", timeClassName);
  const now = <span className="glint-bar-time">{formatDuration(progressMs)}</span>;
  const total = <span className="glint-bar-time">{formatLength(durationMs)}</span>;
  const bar = <SeekBar />;
  if (inline) return <div className={cn("flex items-center gap-3", times, className)}>{now}{bar}{total}</div>;
  return (
    <div className={className}>
      {bar}
      <div className={cn("flex justify-between", times)}>{now}{total}</div>
    </div>
  );
}
