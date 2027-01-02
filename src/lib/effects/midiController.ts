import { create } from "zustand";
import { effectsWork } from "@/lib/effects/available";
import { pressCut, releaseCut } from "@/lib/effects/cuts";
import { type KeysKnob, type KeysPad, learnMidi, type MidiKnob, type MidiMap, midiAction, midiLabel, type MidiTarget, PEDAL, readBend, readMidi, readMidiMap, targetName } from "@/lib/effects/midi";
import { Channel, invoke } from "@/lib/ipc";
import { isMainWindow } from "@/lib/runtime";
import type { MidiMeter } from "@/lib/effects/midiCheck";
import { useEffectsStore } from "@/store/effectsStore";
import { useMessageStore } from "@/store/messageStore";

const KEY = "glint_midi_v1";
/** A fast knob sends more messages than anyone can hear. */
const KNOB_MS = 16;

/** How often to look for controllers that were plugged in or out, where nobody says so. */
const LOOK_MS = 3000;

/** Glint can also read controllers by itself, past the web page. Only on Windows. */
export const canReadDirectly = () => isMainWindow() && /Windows/.test(navigator.userAgent);

/** Gets every message while someone looks at the MIDI check. */
let meter: MidiMeter | null = null;
export const setMidiMeter = (next: MidiMeter | null) => void (meter = next);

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

/** What else a controller does for Keys. */
export interface KeysHands {
  /** Knobs, from 0 to 1. Only the last place of each one, once per frame. */
  turn(knobs: [KeysKnob, number][]): void;
  /** `strength` is from 0 to 1. */
  press(pad: KeysPad, strength: number): void;
  /** The sustain pedal. */
  pedal(down: boolean): void;
  /** The pitch wheel, from -1 to 1. */
  bend(to: number): void;
}
const hands = new Set<KeysHands>();

/** Returns a way to stop. */
export function onKeysMidi(then: KeysHands): () => void {
  hands.add(then);
  return () => void hands.delete(then);
}

interface MidiStore {
  status: "off" | "asking" | "on" | "refused";
  /** The controllers that are plugged in. */
  names: string[];
  map: MidiMap;
  /** The control that takes over the next knob or key somebody uses. */
  learning: MidiTarget | null;
  /** Glint reads the controller by itself. */
  direct: boolean;
  setDirect: (direct: boolean) => Promise<void>;
  connect: () => Promise<void>;
  disconnect: () => void;
  learn: (target: MidiTarget | null) => void;
  forget: (target: MidiTarget) => void;
  /** From a backup. What was learned here stays. */
  restore: (map: MidiMap) => void;
}

function readSaved(): { on: boolean; direct: boolean; map: MidiMap } {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
    return { on: saved.on === true, direct: saved.direct === true, map: readMidiMap(saved.map) };
  } catch {
    return { on: false, direct: false, map: {} };
  }
}

export const useMidiStore = create<MidiStore>((set, get) => {
  let access: MIDIAccess | null = null;
  /** Counts up, so an older way of listening knows that it's over. */
  let way = 0;
  let looking = 0;
  let waiting: Partial<Record<MidiKnob, number>> = {};
  let timer = 0;
  const turned = new Map<KeysKnob, number>();

  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ on: get().status === "on", direct: get().direct, map: get().map }));
    } catch {
      // It still works until Glint closes
    }
  };
  const turnKnobs = () => {
    timer = 0;
    const patch = waiting;
    waiting = {};
    if (turned.size > 0) {
      const knobs = [...turned];
      turned.clear();
      hands.forEach((h) => h.turn(knobs));
    }
    if (Object.keys(patch).length > 0 && effectsWork()) useEffectsStore.getState().setEffects(patch);
  };
  const onMessage = (e: Event) => {
    const { data, timeStamp } = e as MIDIMessageEvent;
    if (data) receive(data, performance.now() - timeStamp);
  };
  const receive = (data: ArrayLike<number>, waited: number) => {
    meter?.hear(data, waited, performance.now());
    const bend = readBend(data);
    if (bend !== null) return hands.forEach((h) => h.bend(bend));
    const message = readMidi(data);
    if (!message) return;
    const { learning, map } = get();
    if (learning) {
      const learned = learnMidi(map, learning, message);
      if (!learned) return;
      const lost = (Object.keys(map) as MidiTarget[]).find((id) => id !== learning && !learned[id]);
      if (lost) useMessageStore.getState().show(`${midiLabel(message)} no longer controls ${targetName(lost)}`);
      set({ map: learned, learning: null });
      save();
      return;
    }
    const action = midiAction(map, message);
    if (!action && message.type === "note") players.forEach((play) => play({ note: message.number, strength: message.value / 127 }));
    if (!action && message.type === "cc" && message.number === PEDAL) hands.forEach((h) => h.pedal(message.value >= 64));
    if (action && "press" in action) return void (action.on && hands.forEach((h) => h.press(action.press, action.strength)));
    if (action && "turn" in action) {
      if (hands.size > 0) turned.set(action.turn, action.part);
      timer ||= window.setTimeout(turnKnobs, KNOB_MS);
      return;
    }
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
    hasNames(names);
  };
  const hasNames = (names: string[]) => {
    // The key to let go may be on the controller that was just unplugged
    if (names.length < get().names.length) letGo();
    set({ names });
  };
  const letGo = () => {
    useEffectsStore.getState().releaseAll();
    hands.forEach((h) => {
      h.pedal(false);
      h.bend(0);
    });
  };
  const listenDirectly = async () => {
    const mine = ++way;
    const heard = new Channel<[number, number, number, number]>();
    heard.onmessage = ([status, first, second, at]) => mine === way && receive([status, first, second], Date.now() - at);
    const names = await invoke<string[]>("start_midi_input", { heard });
    if (mine !== way) return;
    hasNames(names);
    let plugged = (await invoke<string[]>("get_midi_inputs")).join();
    window.clearInterval(looking);
    looking = window.setInterval(async () => {
      const now = (await invoke<string[]>("get_midi_inputs").catch(() => [])).join();
      if (mine !== way || now === plugged) return;
      plugged = now;
      window.clearInterval(looking);
      void listenDirectly().catch(() => hasNames([]));
    }, LOOK_MS);
  };
  /** Ends either way of listening. */
  const stop = async () => {
    way++;
    window.clearInterval(looking);
    const before = access;
    access = null;
    if (before) before.onstatechange = null;
    const inputs: MIDIInput[] = [];
    before?.inputs.forEach((input) => {
      input.onmidimessage = null;
      inputs.push(input);
    });
    if (!canReadDirectly()) return;
    // An open one may keep the other way from listening
    await Promise.allSettled([invoke("stop_midi_input"), ...inputs.map((input) => input.close())]);
  };

  return {
    status: "off",
    names: [],
    map: readSaved().map,
    learning: null,
    direct: readSaved().direct && canReadDirectly(),
    connect: async () => {
      if (get().status === "asking" || get().status === "on") return;
      set({ status: "asking" });
      if (get().direct) {
        try {
          await listenDirectly();
          if (get().status !== "asking") return void stop();
          set({ status: "on" });
          return save();
        } catch {
          // The page's own way may still work
          await stop();
          set({ direct: false });
        }
      }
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
      void stop();
      window.clearTimeout(timer);
      timer = 0;
      waiting = {};
      turned.clear();
      letGo();
      set({ status: "off", names: [], learning: null });
      save();
    },
    setDirect: async (direct) => {
      if (direct === get().direct) return;
      if (get().status === "on") get().disconnect();
      await stop();
      set({ direct });
      await get().connect();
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
    const { direct } = useMidiStore.getState();
    if (direct || (await navigator.permissions.query({ name: "midi" as PermissionName })).state === "granted") await useMidiStore.getState().connect();
  } catch {
    // The button is still there
  }
}
