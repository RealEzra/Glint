import { create } from "zustand";
import { effectsWork } from "@/lib/effects/available";
import { pressCut, releaseCut } from "@/lib/effects/cuts";
import { learnMidi, type MidiKnob, type MidiMap, midiAction, type MidiTarget, readMidi, readMidiMap } from "@/lib/effects/midi";
import { useEffectsStore } from "@/store/effectsStore";

const KEY = "glint_midi_v1";
/** A fast knob sends more messages than anyone can hear. */
const KNOB_MS = 16;

/** Not in the webviews of macOS and Linux. */
export const hasMidi = () => typeof navigator !== "undefined" && "requestMIDIAccess" in navigator;

/** A key on a MIDI keyboard, for whoever wants to play it. `strength` is 0 once it's let go. */
export type MidiNote = { note: number; strength: number };
const players = new Set<(played: MidiNote) => void>();

/** Hears keys that don't control an effect. Returns a way to stop. */
export function onMidiNote(then: (played: MidiNote) => void): () => void {
  players.add(then);
  return () => void players.delete(then);
}

const turners = new Set<(part: number) => void>();

/** Hears the knob for the cutoff of someone's own sound, from 0 to 1. Returns a way to stop. */
export function onMidiCutoff(then: (part: number) => void): () => void {
  turners.add(then);
  return () => void turners.delete(then);
}

interface MidiStore {
  status: "off" | "asking" | "on" | "refused";
  /** The controllers that are plugged in. */
  names: string[];
  map: MidiMap;
  /** The control that takes over the next knob or key somebody uses. */
  learning: MidiTarget | null;
  connect: () => Promise<void>;
  disconnect: () => void;
  learn: (target: MidiTarget | null) => void;
  forget: (target: MidiTarget) => void;
  /** From a backup. What was learned here stays. */
  restore: (map: MidiMap) => void;
}

function readSaved(): { on: boolean; map: MidiMap } {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
    return { on: saved.on === true, map: readMidiMap(saved.map) };
  } catch {
    return { on: false, map: {} };
  }
}

export const useMidiStore = create<MidiStore>((set, get) => {
  let access: MIDIAccess | null = null;
  let waiting: Partial<Record<MidiKnob, number>> = {};
  let timer = 0;

  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ on: get().status === "on", map: get().map }));
    } catch {
      // It still works until Glint closes
    }
  };
  const turnKnobs = () => {
    timer = 0;
    const patch = waiting;
    waiting = {};
    if (effectsWork()) useEffectsStore.getState().setEffects(patch);
  };
  const onMessage = (e: Event) => {
    const message = readMidi((e as MIDIMessageEvent).data);
    if (!message) return;
    const { learning, map } = get();
    if (learning) {
      const learned = learnMidi(map, learning, message);
      if (!learned) return;
      set({ map: learned, learning: null });
      save();
      return;
    }
    const action = midiAction(map, message);
    if (!action && message.type === "note") players.forEach((play) => play({ note: message.number, strength: message.value / 127 }));
    if (action && "cutoff" in action) return turners.forEach((turn) => turn(action.cutoff));
    if (!action || !effectsWork()) return;
    if ("knob" in action) {
      waiting[action.knob] = action.value;
      timer ||= window.setTimeout(turnKnobs, KNOB_MS);
    } else if ("cut" in action) (action.on ? pressCut : releaseCut)(action.cut);
    else if (action.on) useEffectsStore.getState().press(action.hold);
    else useEffectsStore.getState().release(action.hold);
  };
  /** Listens to everything that's plugged in, also later on. */
  const listen = () => {
    const names: string[] = [];
    access?.inputs.forEach((input) => {
      if (input.state === "disconnected") return;
      input.onmidimessage = onMessage;
      names.push(input.name || "MIDI controller");
    });
    // The key to let go may be on the controller that was just unplugged
    if (names.length < get().names.length) useEffectsStore.getState().releaseAll();
    set({ names });
  };

  return {
    status: "off",
    names: [],
    map: readSaved().map,
    learning: null,
    connect: async () => {
      if (get().status === "asking" || get().status === "on") return;
      set({ status: "asking" });
      let answer: MIDIAccess;
      try {
        answer = await navigator.requestMIDIAccess();
      } catch {
        if (get().status === "asking") set({ status: "refused" });
        return;
      }
      // Turned off again in the meantime
      if (get().status !== "asking") return;
      access = answer;
      access.onstatechange = listen;
      set({ status: "on" });
      listen();
      save();
    },
    disconnect: () => {
      access?.inputs.forEach((input) => (input.onmidimessage = null));
      if (access) access.onstatechange = null;
      access = null;
      window.clearTimeout(timer);
      timer = 0;
      waiting = {};
      useEffectsStore.getState().releaseAll();
      set({ status: "off", names: [], learning: null });
      save();
    },
    learn: (learning) => {
      useEffectsStore.getState().releaseAll();
      set({ learning });
    },
    forget: (target) => {
      const { [target]: _gone, ...map } = get().map;
      set({ map });
      save();
    },
    restore: (map) => {
      if (Object.keys(get().map).length > 0 || Object.keys(map).length === 0) return;
      set({ map });
      save();
    },
  };
});

/** Connects again after a restart, but only when that doesn't ask for anything. */
export async function reconnectMidi() {
  if (!hasMidi() || !readSaved().on) return;
  try {
    const { state } = await navigator.permissions.query({ name: "midi" as PermissionName });
    if (state === "granted") await useMidiStore.getState().connect();
  } catch {
    // The button is still there
  }
}
