import type { CSSProperties } from "react";
import { type Mixtape, type Side, SIDE_NAMES } from "@/lib/tape/mixtape";
import { cn } from "@/lib/utils";

interface CassetteProps {
  tape: Pick<Mixtape, "label" | "color" | "minutes">;
  side?: Side;
  turning?: boolean;
  /** How much of the side has wound to the right, from 0 to 1. Without it, no tape is seen on the reels. */
  part?: number;
  /** The reels turn. */
  moves?: "play" | "on" | "back";
  className?: string;
}

/** A cassette with a handwritten label. */
export function Cassette({ tape, side = 0, turning, part, moves, className }: CassetteProps) {
  return (
    <div aria-hidden className={cn("tape", className)} data-side={SIDE_NAMES[side]} data-turning={turning || undefined} data-moves={moves} style={{ "--tape": tape.color, ...(part !== undefined && { "--left": 1 - part, "--right": part }) } as CSSProperties}>
      <div className="tape-label">
        <b>{SIDE_NAMES[side]}</b>
        <span>{tape.label || "Untitled"}</span>
        <i>{tape.minutes}</i>
      </div>
      <div className="tape-window" data-wound={part !== undefined || undefined}>
        <span className="tape-hub" />
        <span className="tape-hub" />
      </div>
      <div className="tape-foot" />
    </div>
  );
}
