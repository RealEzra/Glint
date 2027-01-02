import { Met } from "@/components/party/Met";

/** Always the same for the same tape, from 0 to `count` - 1. */
function pick(id: string, salt: number, count: number): number {
  let h = salt;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h ^ (h >>> 15)) >>> 0) % count;
}

// The label is 88 by 42 here. Nothing covers the side's letter, and the writing shows through the sticky tape.
const FOLDS = ["M58 0C57 12 61 25 59 42", "M88 9C74 14 66 30 62 42", "M0 33C14 29 30 34 46 42", "M30 0C33 13 29 28 32 42"];
const CORNERS = ["M88 29.5L85.6 31.2 86 33.4 82.8 34.8 82.4 37.5 79.2 38.6 78.4 40.8 76 42", "M0 31L2.2 32.1 2.6 34.6 5.3 35.5 6.4 38.1 9.1 38.9 10 40.7 12.5 42"];
const CORNER_ENDS = ["L90 44V29Z", "L-2 44V31Z"];
const STRIPS = ["translate(70 3) rotate(-24)", "translate(44 38.5) rotate(3)", "translate(20 39) rotate(-6)", "translate(83 20) rotate(80)"];
/** Torn off a roll, so its ends are jagged. */
const STRIP = "M-13 -3.4H13L12.1 -2.2 13 -1 12.1 0.2 13 1.4 12.1 2.5 13 3.4H-13L-12.1 2.2 -13 1 -12.1 -0.2 -13 -1.4 -12.1 -2.5Z";

/** What years in a glove compartment do to a label: a fold, a worn corner, and at last someone mends it. */
export function Wear({ id, level }: { id: string; level: number }) {
  const corner = pick(id, 5, CORNERS.length);
  const fold = FOLDS[pick(id, 3, FOLDS.length)];
  return (
    <svg viewBox="0 0 88 42" preserveAspectRatio="none" className="tape-wear">
      <Met id="worn" />
      <path className="tape-fold-shade" d={fold} />
      <path className="tape-fold" d={fold} />
      {level > 1 && (
        <>
          <path className="tape-torn" d={CORNERS[corner] + CORNER_ENDS[corner]} />
          <path className="tape-torn-edge" d={CORNERS[corner]} />
        </>
      )}
      {level > 2 && <path className="tape-strip" d={STRIP} transform={STRIPS[pick(id, 9, STRIPS.length)]} />}
    </svg>
  );
}
