import type { CSSProperties } from "react";
import { type Mixtape, type Side, SIDE_NAMES } from "@/lib/tape/mixtape";
import { cn } from "@/lib/utils";

/** A cassette with a handwritten label. */
export function Cassette({ tape, side = 0, turning, className }: { tape: Pick<Mixtape, "label" | "color" | "minutes">; side?: Side; turning?: boolean; className?: string }) {
  return (
    <div aria-hidden className={cn("tape", className)} data-side={SIDE_NAMES[side]} data-turning={turning || undefined} style={{ "--tape": tape.color } as CSSProperties}>
      <div className="tape-label">
        <b>{SIDE_NAMES[side]}</b>
        <span>{tape.label || "Untitled"}</span>
        <i>{tape.minutes}</i>
      </div>
      <div className="tape-window">
        <span className="tape-hub" />
        <span className="tape-hub" />
      </div>
      <div className="tape-foot" />
    </div>
  );
}
