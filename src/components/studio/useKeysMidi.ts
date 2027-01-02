import { useEffect, useRef } from "react";
import { create } from "zustand";
import type { KeysKnob, KeysPad } from "@/lib/effects/midi";
import { onKeysMidi, useMidiStore } from "@/lib/effects/midiController";
import { Pickup } from "@/lib/effects/pickup";
import { knobPart, knobValue } from "@/lib/studio/dsp";
import { PATTERN_NAMES } from "@/lib/studio/drumMachine";
import { KIT } from "@/lib/studio/instrument";
import { FILTERS, rangeOf, SOUNDS, WAVES } from "@/lib/studio/ownSound";
import { useStudioStore } from "@/lib/studio/studioStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

/** The pitch wheel goes this far each way, in cents. */
const BEND = 200;

/** What the controls on the hardware are given out for. */
export type MappedPart = "sound" | "drums";
interface KeysMidi {
  mapping: MappedPart | null;
  setMapping: (mapping: MappedPart | null) => void;
  /** Hardware knobs that haven't been turned to their value yet, and where they are. */
  away: Partial<Record<KeysKnob, number>>;
}
export const useKeysMidiStore = create<KeysMidi>((set) => ({
  mapping: null,
  setMapping: (mapping) => {
    useMidiStore.getState().learn(null);
    set({ mapping });
  },
  away: {},
}));

const after = <T,>(all: readonly T[], now: T): T => all[(all.indexOf(now) + 1) % all.length];

function press(pad: KeysPad, strength: number) {
  const { keysVoice, keysOwn, keysKept, keysDrums, change } = useStudioStore.getState();
  const along = usePlayerStore.getState().along();
  const drum = KIT.find((d) => pad === `drum-${d.id}`);
  // Even a soft tap has to be heard
  if (drum) return along?.tap(drum.id, 0.25 + strength * 0.75);
  if (pad === "machine") return along?.machineRuns ? along.stopMachine() : along?.startMachine();
  const pattern = PATTERN_NAMES.findIndex((name) => pad === `pattern-${name}`);
  if (pattern >= 0) return change({ keysDrums: { ...keysDrums, shown: pattern } });
  if (keysVoice !== "own") return;
  if (pad === "next" || pad === "previous") {
    const all = [...keysKept, ...SOUNDS];
    const now = all.findIndex((s) => JSON.stringify(s.sound) === JSON.stringify(keysOwn));
    const to = now < 0 ? 0 : (now + (pad === "next" ? 1 : all.length - 1)) % all.length;
    change({ keysOwn: { ...all[to].sound } });
    useMessageStore.getState().show(all[to].name);
  } else if (pad === "filter") change({ keysOwn: { ...keysOwn, filter: after(FILTERS.map((f) => f.id), keysOwn.filter) } });
  else if (pad === "wave" || pad === "second") change({ keysOwn: { ...keysOwn, [pad]: after(WAVES.map((w) => w.id), keysOwn[pad]) } });
}

/** Knobs, pads, the pedal and the pitch wheel, while Keys is open. `release` lets a key go that the pedal held. */
export function useKeysMidi(release: (by: string) => void) {
  const pedal = useRef({ down: false, held: new Set<string>() });
  useEffect(() => {
    const pickup = new Pickup<KeysKnob>();
    const { held } = pedal.current;
    const stop = onKeysMidi({
      press,
      turn: (knobs) => {
        const { keysVoice, keysOwn, keysLevel, change } = useStudioStore.getState();
        const sound = { ...keysOwn };
        let level = keysLevel;
        const away = { ...useKeysMidiStore.getState().away };
        for (const [name, part] of knobs) {
          if (name !== "volume" && keysVoice !== "own") continue;
          const follows = pickup.turn(name, part, name === "volume" ? level : knobPart(sound[name], rangeOf(name)));
          if (follows) delete away[name];
          else away[name] = part;
          if (!follows) continue;
          if (name === "volume") level = part;
          else sound[name] = knobValue(part, rangeOf(name));
        }
        useKeysMidiStore.setState({ away });
        change({ keysOwn: sound, keysLevel: level });
      },
      pedal: (down) => {
        pedal.current.down = down;
        if (down) return;
        const keys = [...held];
        held.clear();
        keys.forEach(release);
      },
      bend: (to) => usePlayerStore.getState().along()?.sound?.setBend(to * BEND),
    });
    return () => {
      stop();
      held.clear();
      pedal.current.down = false;
      useKeysMidiStore.setState({ away: {} });
      useKeysMidiStore.getState().setMapping(null);
    };
  }, [release]);

  return {
    /** Whether the pedal holds a key that was let go. */
    holds: (by: string) => pedal.current.down && Boolean(pedal.current.held.add(by)),
    /** A key that the pedal still holds is pressed again. */
    strikes: (by: string) => pedal.current.held.delete(by) && release(by),
    forget: () => pedal.current.held.clear(),
  };
}
