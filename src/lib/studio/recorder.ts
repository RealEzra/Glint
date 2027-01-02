import { create } from "zustand";
import type { PlayAlong } from "@/lib/local/playAlong";
import type { SoundRack } from "@/lib/local/soundRack";
import { mix, type Piece, Source } from "@/lib/studio/recording";
import { makeWav } from "@/lib/studio/wav";
import { useMessageStore } from "@/store/messageStore";

/** It's kept in memory, which takes about 12 MB a minute for each of the two sounds. */
export const MOST_SECONDS = 300;
export const SOON_SECONDS = 270;
const LOOK_MS = 100;
/** The last piece is there long before this. */
const LAST_PIECE_MS = 150;
const PEAK = 0.89;

export interface Take {
  url: string;
  file: Blob;
  seconds: number;
}
interface RecorderStore {
  state: "off" | "starting" | "recording" | "ending";
  /** When it began, in the page's milliseconds. */
  since: number;
  withSong: boolean;
  take: Take | null;
  /** Records Keys, and the song too when it should. */
  start: (along: PlayAlong, withSong: boolean) => Promise<void>;
  stop: () => Promise<void>;
  /** Keys closes, and its sound with it. What was recorded stays. */
  cutOff: () => void;
  /** Returns a way to take it back. */
  throwAway: () => () => void;
}

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();
const load = (context: BaseAudioContext) => {
  const ready = loaded.get(context) ?? context.audioWorklet.addModule(`${import.meta.env.BASE_URL}recorder.js`);
  loaded.set(context, ready);
  return ready;
};

/** The same as in recorder.js, which leaves out samples that nobody hears. */
const stepFor = (rate: number) => (rate > 96_000 ? 4 : rate > 48_000 ? 2 : 1);

/** Listens to one sound until it's stopped. */
class Listener {
  readonly source: Source;
  private node: AudioWorkletNode;
  private unplug: () => void;
  private last: (() => void) | null = null;

  constructor(private context: AudioContext, delay: number, plug: (node: AudioNode) => () => void) {
    this.source = new Source(context.sampleRate / stepFor(context.sampleRate), delay);
    this.node = new AudioWorkletNode(context, "glint-recorder", { numberOfOutputs: 0, channelCount: 2, channelCountMode: "explicit" });
    this.look();
    this.node.port.onmessage = ({ data }: MessageEvent<Piece | null>) => {
      if (!data) return this.last?.();
      this.look();
      this.source.add(data);
    };
    this.unplug = plug(this.node);
  }

  look() {
    if (this.context.state === "running") this.source.look(this.context.currentTime, performance.now() / 1000);
  }

  async stop() {
    await new Promise<void>((done) => {
      this.last = done;
      this.node.port.postMessage("stop");
      // A sound that rests doesn't answer
      window.setTimeout(done, LAST_PIECE_MS);
    });
    this.cut();
  }

  cut() {
    this.unplug();
    this.node.port.onmessage = null;
  }
}

/** Only what its speakers take. The rest of its delay has happened by the time it's recorded. */
const speakers = (context: AudioContext) => Math.min(1, context.outputLatency || context.baseLatency || 0);

export const useRecorder = create<RecorderStore>((set, get) => {
  let keys: Listener | null = null;
  let songs: { rack: SoundRack; listener: Listener }[] = [];
  let timer = 0;

  const addSong = async (rack: SoundRack) => {
    await load(rack.context);
    if (get().state !== "recording" && get().state !== "starting") return;
    if (songs.some((s) => s.rack === rack)) return;
    songs.push({ rack, listener: new Listener(rack.context, speakers(rack.context), (node) => rack.tap(node)) });
  };
  const finish = () => {
    const from = get().since / 1000;
    const to = Math.min(from + MOST_SECONDS, performance.now() / 1000);
    const sources = [...(keys ? [keys.source] : []), ...songs.map((s) => s.listener.source)];
    const rate = keys?.source.rate ?? 48_000;
    keys = null;
    songs = [];
    const samples = mix(sources, from, to, rate, PEAK);
    const wav = makeWav(samples.length / 2, rate);
    new Int16Array(wav, 44).set(samples);
    const file = new Blob([wav], { type: "audio/wav" });
    set({ state: "off", take: { file, url: URL.createObjectURL(file), seconds: samples.length / 2 / rate } });
  };

  return {
    state: "off",
    since: 0,
    withSong: false,
    take: null,
    start: async (along, withSong) => {
      const { sound } = along;
      if (get().state !== "off" || !sound?.live) return;
      const { live } = sound;
      const before = get().take;
      set({ state: "starting", withSong });
      try {
        sound.wake();
        await load(live);
        const rack = withSong ? along.songRack : null;
        // Keys was closed in the meantime
        if (along.sound !== sound) return set({ state: "off" });
        if (rack) await addSong(rack);
        keys = new Listener(live, speakers(live), (node) => sound.tap(node));
      } catch {
        songs.forEach((s) => s.listener.cut());
        songs = [];
        set({ state: "off" });
        return useMessageStore.getState().showError("Recording couldn't start.");
      }
      if (before) URL.revokeObjectURL(before.url);
      set({ state: "recording", since: performance.now(), take: null });
      timer = window.setInterval(() => {
        keys?.look();
        songs.forEach((s) => s.listener.look());
        // The song's sound can be made anew
        const now = withSong ? along.songRack : null;
        if (now && !songs.some((s) => s.rack === now)) void addSong(now).catch(() => {});
        if (performance.now() - get().since < MOST_SECONDS * 1000) return;
        useMessageStore.getState().show("The recording is full after 5 minutes. Everything until now is kept.");
        void get().stop();
      }, LOOK_MS);
    },
    stop: async () => {
      if (get().state !== "recording") return;
      window.clearInterval(timer);
      set({ state: "ending" });
      await Promise.all([keys?.stop(), ...songs.map((s) => s.listener.stop())]);
      // Keys was closed while it waited
      if (get().state === "ending") finish();
    },
    cutOff: () => {
      const { state } = get();
      if (state !== "recording" && state !== "ending") return;
      window.clearInterval(timer);
      keys?.cut();
      songs.forEach((s) => s.listener.cut());
      finish();
      if (state === "recording") useMessageStore.getState().show("Recording stopped. It waits in Keys until you close Glint.");
    },
    throwAway: () => {
      const { take } = get();
      set({ take: null });
      return () => get().state === "off" && !get().take && set({ take });
    },
  };
});
