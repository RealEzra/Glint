import { type CompressorSettings, compressedDb } from "@/lib/local/effects";

type Curve = Pick<CompressorSettings, "threshold" | "ratio" | "knee">;

/** Browsers start the soft bend at the threshold, not around it. */
export const bendMiddle = ({ threshold, knee }: Curve) => threshold + knee / 2;

/** How loud something comes out of the browser's compressor, in decibels, before it turns anything up. */
export const curveDb = (db: number, set: Curve) => compressedDb(db, { ...set, threshold: bendMiddle(set) });

/** The ratio with which the loudest tone comes out at `db`, for dragging the end of the curve. */
export function ratioFor(db: number, set: Curve): number {
  const middle = bendMiddle(set);
  // Nothing is loud enough to change, so the end of the curve can't move
  if (set.threshold >= 0) return set.ratio;
  // How much of each decibel stays. The loudest tone is past the bend or, with a high threshold, still in it.
  const stays = middle + set.knee / 2 <= 0 ? (db - middle) / -middle : 1 + (2 * set.knee * db) / set.threshold ** 2;
  return stays > 0 ? 1 / stays : Infinity;
}

/** Browsers always turn the sound back up by 0.6 of what the loudest possible tone loses, in decibels. */
export const ownMakeupDb = (set: Curve) => -0.6 * curveDb(0, set);
