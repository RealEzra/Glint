import type { CutId } from "@/lib/local/effects";
import { useEffectsStore } from "@/store/effectsStore";

/** Anyone who lets go before this meant to keep it. */
const TAP_MS = 250;

const pressed = new Map<CutId, { wasOut: boolean; at: number }>();

/** A part goes out while its button is down. A tap keeps it out, and the next tap brings it back. */
export function pressCut(cut: CutId) {
  if (pressed.has(cut)) return;
  const { effects, setEffects } = useEffectsStore.getState();
  pressed.set(cut, { wasOut: effects[cut], at: performance.now() });
  setEffects({ [cut]: !effects[cut] });
}

export function releaseCut(cut: CutId) {
  const down = pressed.get(cut);
  pressed.delete(cut);
  if (!down || performance.now() - down.at < TAP_MS) return;
  // Whoever holds one that's out already wants to hear it for as long
  useEffectsStore.getState().setEffects({ [cut]: down.wasOut });
}
