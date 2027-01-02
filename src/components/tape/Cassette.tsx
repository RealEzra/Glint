import type { CSSProperties } from "react";
import { Wear } from "@/components/tape/Wear";
import { type Mixtape, type Side, SIDE_NAMES, wearOf } from "@/lib/tape/mixtape";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";

interface CassetteProps {
  tape: Pick<Mixtape, "label" | "color" | "minutes"> & Partial<Pick<Mixtape, "id" | "heard" | "sides">>;
  side?: Side;
  /** Nobody has seen this side before, so there's nothing on its label. */
  isSideC?: boolean;
  turning?: boolean;
  /** How much of the side has wound to the right, from 0 to 1. Without it, no tape is seen on the reels. */
  part?: number;
  /** The reels turn. */
  moves?: "play" | "on" | "back";
  className?: string;
}

/** A cassette with a handwritten label. */
export function Cassette({ tape, side = 0, isSideC, turning, part, moves, className }: CassetteProps) {
  const surprises = useAppStore((s) => s.surprises);
  const wear = surprises ? wearOf(tape) : 0;
  return (
    <div aria-hidden className={cn("tape", className)} data-side={SIDE_NAMES[side]} data-turning={turning || undefined} data-moves={moves} data-worn={wear || undefined} style={{ "--tape": tape.color, ...(part !== undefined && { "--left": 1 - part, "--right": part }) } as CSSProperties}>
      <div className="tape-label">
        <b>{isSideC ? "C" : SIDE_NAMES[side]}</b>
        <span>{isSideC ? "" : tape.label || "Untitled"}</span>
        <i>{tape.minutes}</i>
        {wear > 0 && <Wear id={tape.id ?? ""} level={wear} />}
      </div>
      <div className="tape-window" data-wound={part !== undefined || undefined}>
        <span className="tape-hub" />
        <span className="tape-hub" />
      </div>
      <div className="tape-foot" />
    </div>
  );
}
