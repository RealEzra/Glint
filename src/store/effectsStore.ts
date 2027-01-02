import { create } from "zustand";
import type { EffectsNow } from "@/lib/jam/jamEffects";
import { type Effects, type HoldEffect, MOODS, NO_EFFECTS } from "@/lib/local/effects";
import { usePlayerStore } from "@/store/playerStore";

/** In a Jam the effects are everyone's, so the Jam has a say in each change. */
export interface EffectsGuard {
  /** What becomes of a change that someone makes here. */
  change(now: EffectsNow, next: EffectsNow): EffectsNow;
  /** False when nothing may be held. Called with null once all is let go, and then the sound is back already. */
  hold(effect: HoldEffect | null, before: HoldEffect | null): boolean;
}

let guard: EffectsGuard | null = null;
export const guardEffects = (next: EffectsGuard | null) => void (guard = next);

interface EffectsStore {
  /** Starts over each time Glint opens, so nobody wonders why their music sounds odd. */
  effects: Effects;
  held: HoldEffect | null;
  /** The mood everything started from. Changing something afterwards keeps it. */
  mood: string | null;
  setEffects: (patch: Partial<Effects>) => void;
  /** Turns a mood on, or off again when it's on already. */
  toggleMood: (id: string) => void;
  /** Starts holding an effect. The newest one is heard, and letting it go brings back the one before. */
  press: (effect: HoldEffect) => void;
  release: (effect: HoldEffect) => void;
  releaseAll: () => void;
  /** Turns everything off. The compressor keeps its settings. */
  reset: () => void;
  /** What someone else in the Jam did. */
  take: (now: EffectsNow) => void;
  takeHeld: (effect: HoldEffect | null) => void;
}

/** Effects for songs that Glint plays itself. Show their controls only while `localActive` is on, and not on Android. */
export const useEffectsStore = create<EffectsStore>((set, get) => {
  const take = ({ effects, mood }: EffectsNow) => {
    set({ effects, mood });
    usePlayerStore.getState().setEffects(effects);
  };
  const apply = (effects: Effects, mood = get().mood) => {
    const next = { effects, mood };
    take(guard?.change(get(), next) ?? next);
  };
  const takeHeld = (held: HoldEffect | null) => {
    if (held === get().held) return;
    set({ held });
    usePlayerStore.getState().holdEffect(held);
  };
  let pressed: HoldEffect[] = [];
  const hold = (next: HoldEffect[]) => {
    // Letting go of nothing leaves alone what someone else holds
    if (next.length === 0 && pressed.length === 0) return;
    const before = pressed[pressed.length - 1] ?? null;
    const held = next[next.length - 1] ?? null;
    if (held && held !== before && guard?.hold(held, before) === false) return;
    pressed = next;
    takeHeld(held);
    if (!held) guard?.hold(null, before);
  };
  return {
    effects: NO_EFFECTS,
    held: null,
    mood: null,
    setEffects: (patch) => apply({ ...get().effects, ...patch }),
    toggleMood: (id) => {
      const mood = MOODS.find((m) => m.id === id);
      // These have their own switches and aren't part of any mood
      const { compressor, lessVocals, pitch, walk, gate, cutBass, cutVoice, cutTreble } = get().effects;
      const kept = { ...NO_EFFECTS, compressor, lessVocals, pitch, walk, gate, cutBass, cutVoice, cutTreble };
      if (!mood || get().mood === id) apply(kept, null);
      else apply({ ...kept, ...mood.effects }, id);
    },
    press: (effect) => hold([...pressed.filter((e) => e !== effect), effect]),
    release: (effect) => hold(pressed.filter((e) => e !== effect)),
    releaseAll: () => hold([]),
    reset: () => apply({ ...NO_EFFECTS, compressor: { ...get().effects.compressor, on: false } }, null),
    take,
    takeHeld,
  };
});
