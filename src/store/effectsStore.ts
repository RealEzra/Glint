import { create } from "zustand";
import { type Effects, type HoldEffect, MOODS, NO_EFFECTS } from "@/lib/local/effects";
import { usePlayerStore } from "@/store/playerStore";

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
}

/** Effects for songs that Glint plays itself. Show their controls only while `localActive` is on, and not on Android. */
export const useEffectsStore = create<EffectsStore>((set, get) => {
  const apply = (effects: Effects, mood = get().mood) => {
    set({ effects, mood });
    usePlayerStore.getState().setEffects(effects);
  };
  let pressed: HoldEffect[] = [];
  const hold = (next: HoldEffect[]) => {
    pressed = next;
    const held = next[next.length - 1] ?? null;
    if (held === get().held) return;
    set({ held });
    usePlayerStore.getState().holdEffect(held);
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
  };
});
