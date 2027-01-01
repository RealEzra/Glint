import { findBeat, onsetsOf } from "@/lib/local/beatMatch";
import type { Deck } from "@/lib/local/deck";
import type { SoundRack } from "@/lib/local/soundRack";

const HOP_SECONDS = 0.01;
/** How much of the song counts. Tempos in tags are rounded, so beats from longer ago would be off. */
const KEEP_SECONDS = 10;
const READ_EVERY_MS = 400;
/** The most an analyser keeps: more than half a second. */
const SAMPLES = 32768;
/** About 15 seconds or more of most files. */
const START_BYTES = 1_500_000;
const START_SECONDS = 12;

type Onset = { at: number; strength: number };

/** Hears where the beats of the playing song are, for a while before it ends. */
export class BeatListener {
  readonly deck: Deck;
  private onsets: Onset[] = [];
  private timer: number;
  private tap: ReturnType<SoundRack["listenTo"]>;

  constructor(rack: SoundRack, deck: Deck) {
    this.deck = deck;
    this.tap = rack.listenTo(deck.audio, SAMPLES);
    const { sampleRate } = rack.context;
    let last = deck.audio.currentTime;
    this.timer = window.setInterval(() => {
      const { currentTime: now, playbackRate } = deck.audio;
      const samples = this.tap?.read();
      // After a jump there's a new start
      if (!samples || now < last || now - last > 2) this.onsets = [];
      if (samples) {
        const hop = HOP_SECONDS * playbackRate;
        const onsets = onsetsOf(samples, sampleRate, HOP_SECONDS);
        const from = now - onsets.length * hop;
        // Only what's new since the last look
        this.onsets.push(...onsets.map((strength, i) => ({ at: from + (i + 0.5) * hop, strength })).filter(({ at }, i) => i > 0 && at > last && at <= now));
        this.onsets = this.onsets.filter(({ at }) => at > now - KEEP_SECONDS);
      }
      last = now;
    }, READ_EVERY_MS);
  }

  /** In seconds of the song. Null when it isn't clear. */
  beatAt(bpm: number): number | null {
    return findBeat(this.onsets, bpm);
  }

  stop() {
    window.clearInterval(this.timer);
    this.tap?.stop();
  }
}

/** Where a beat near the start of a song is, in seconds. Null when it can't be told. */
export async function findFirstBeat(rack: SoundRack, deck: Deck, bpm: number): Promise<number | null> {
  const bytes = await deck.readStart(START_BYTES);
  if (!bytes) return null;
  try {
    const { sampleRate } = rack.context;
    const sound = await rack.context.decodeAudioData(bytes);
    const samples = sound.getChannelData(0).subarray(0, START_SECONDS * sampleRate);
    return findBeat(onsetsOf(samples, sampleRate, HOP_SECONDS).map((strength, i) => ({ at: (i + 0.5) * HOP_SECONDS, strength })), bpm);
  } catch {
    // Some formats can't be read in part
    return null;
  }
}
