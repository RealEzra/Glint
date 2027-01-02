import type { Deck } from "@/lib/local/deck";
import type { SoundRack } from "@/lib/local/soundRack";

/** Whole songs are kept in memory, so they can't be endless. */
const LONGEST_MS = 12 * 60_000;
const OPEN_MS = 10_000;
/** For reading ahead, before there's a rack with a rate of its own. */
const RATE = 48_000;

interface SoundHost {
  /** Makes the sound go through the rack, or gives null when that can't be done. */
  rack: () => SoundRack | null;
  deck: () => Deck;
}

interface Sound {
  path: string;
  sound: AudioBuffer;
}

/** The whole playing song in memory, to cut pieces from. */
export class SongSound {
  private host: SoundHost;
  private song: Sound | null = null;
  private reading: { path: string; sound: Promise<Sound | null> } | null = null;

  constructor(host: SoundHost) {
    this.host = host;
  }

  /** Null when the song can't be read, or another one plays by then. `ahead` of time, the sound doesn't go through the rack yet. */
  async read(ahead = false): Promise<Sound | "too-long" | null> {
    const deck = this.host.deck();
    const path = deck.track?.path;
    if (!path) return null;
    const context = ahead ? new OfflineAudioContext(2, 1, RATE) : this.host.rack()?.context;
    if (!context) return null;
    if (deck.durationMs > LONGEST_MS) return "too-long";
    const kept = this.kept(path);
    if (kept) return kept;
    this.song = null;
    if (this.reading?.path !== path) this.reading = { path, sound: this.decode(deck, path, context) };
    const { reading } = this;
    const song = await reading.sound;
    if (this.reading === reading) {
      this.reading = null;
      this.song = song;
    }
    // It may have been let go in the meantime
    return this.kept(path);
  }

  private kept(path: string): Sound | null {
    return this.song?.path === path ? this.song : null;
  }

  private async decode(deck: Deck, path: string, context: BaseAudioContext): Promise<Sound | null> {
    // The first time, the song is opened again to go through the rack
    if (!(await opened(deck)) || deck.durationMs > LONGEST_MS) return null;
    const file = await deck.readStart(Infinity);
    const sound = file && (await context.decodeAudioData(file).catch(() => null));
    return sound && this.host.deck().track?.path === path ? { path, sound } : null;
  }

  forget() {
    this.reading = null;
    this.song = null;
  }
}

async function opened(deck: Deck): Promise<boolean> {
  const until = performance.now() + OPEN_MS;
  while (deck.audio.readyState < HTMLMediaElement.HAVE_METADATA) {
    if (deck.failed || performance.now() > until) return false;
    await new Promise((then) => window.setTimeout(then, 50));
  }
  return true;
}
