import type { RefObject } from "react";
import { clamp, vuPart } from "@/lib/studio/dsp";
import { useStudioStore } from "@/lib/studio/studioStore";
import { useAppStore } from "@/store/appStore";

/** Degrees the needle swings to each side. */
const SWING = 46;
const CENTER = { x: 100, y: 128 };
const RADIUS = 92;

/** Moves the needle of a dial. `part` goes from 0 to 1, and a little further on both sides like a real one. */
export function setNeedle(needle: SVGGElement | null, part: number) {
  if (needle) needle.style.transform = `rotate(${((clamp(part, -0.02, 1.07) - 0.5) * 2 * SWING).toFixed(2)}deg)`;
}

const spot = (part: number, radius: number) => {
  const angle = ((part - 0.5) * 2 * SWING * Math.PI) / 180;
  return [CENTER.x + radius * Math.sin(angle), CENTER.y - radius * Math.cos(angle)] as const;
};
const arc = (from: number, to: number, radius: number) => {
  const [x1, y1] = spot(from, radius), [x2, y2] = spot(to, radius);
  return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${radius} ${radius} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
};

export interface Mark {
  /** On the VU scale, so 3 is the right end. */
  at: number;
  text?: string;
}

const VU_MARKS: Mark[] = [
  { at: -20, text: "20" }, { at: -10, text: "10" }, { at: -7, text: "7" }, { at: -5, text: "5" }, { at: -3, text: "3" }, { at: -2 },
  { at: -1, text: "1" }, { at: 0, text: "0" }, { at: 1 }, { at: 2 }, { at: 3, text: "3" },
];

/** A backlit meter with a needle. The page moves the needle through `needle`. */
export function Dial({ label, name, needle, marks = VU_MARKS, redFrom = 0, lamp, onTap }: {
  /** What a screen reader says. */
  label: string;
  /** Printed on the glass. */
  name: string;
  needle: RefObject<SVGGElement | null>;
  marks?: Mark[];
  /** Where the red part starts, on the VU scale. Null for none. */
  redFrom?: number | null;
  lamp?: RefObject<SVGGElement | null>;
  onTap?: () => void;
}) {
  const tubes = useStudioStore((s) => s.tubes);
  const surprises = useAppStore((s) => s.surprises);
  const red = redFrom === null ? null : vuPart(redFrom);
  return (
    <div className="studio-dial" data-tubes={(tubes && surprises) || undefined} onPointerDown={onTap}>
      <svg viewBox="0 0 200 112" role="img" aria-label={label}>
        <path className="studio-dial-line" d={arc(0, red ?? 1, RADIUS)} />
        {red !== null && <path className="studio-dial-red" d={arc(red, 1, RADIUS)} />}
        {marks.map(({ at, text }) => {
          const part = vuPart(at);
          const isRed = red !== null && at >= redFrom! && at !== redFrom;
          const [x1, y1] = spot(part, RADIUS), [x2, y2] = spot(part, RADIUS + (text ? 8 : 5));
          const [tx, ty] = spot(part, RADIUS + 14.5);
          return (
            <g key={at} className={isRed ? "studio-dial-hot" : undefined}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} />
              {text && <text x={tx} y={ty + 2.8}>{text}</text>}
            </g>
          );
        })}
        <text className="studio-dial-name" x="100" y="72">{name}</text>
        {lamp && (
          <g>
            <circle className="studio-lamp" cx="180" cy="94" r="4.5" />
            <g ref={lamp} className="studio-lamp-lit"><circle cx="180" cy="94" r="9" /><circle cx="180" cy="94" r="4.5" /></g>
            <text className="studio-dial-small" x="180" y="107">PEAK</text>
          </g>
        )}
        <g ref={needle} className="studio-needle" style={{ transform: `rotate(${-SWING}deg)` }}>
          <line x1={CENTER.x} y1={CENTER.y} x2={CENTER.x} y2={CENTER.y - RADIUS - 5} />
        </g>
        <path className="studio-dial-foot" d="M78 112a22 22 0 0 1 44 0z" />
      </svg>
    </div>
  );
}
