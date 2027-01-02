import { purr } from "@/lib/party/noises";
import { Instrument } from "@/lib/studio/instrument";
import { fits, type MusicKey, readKey, wrap12 } from "@/lib/studio/musicKey";
import { usePlayerStore } from "@/store/playerStore";

/** The first picture plays the song's own note from around here, and each one after it the next note of the key. */
const LOWEST = 55;
/** Quieter than the music, since it goes along with it. */
const LOUDNESS = 0.55;
/** By then nobody plays anymore. */
const IDLE_MS = 20_000;
const C_MAJOR: MusicKey = { root: 0, minor: false };

/** After three octaves it goes back down. Higher than that, bells only click. */
const TOP = 21;

/** The note that a place on the shelf plays. They go up, as on a piano with just the keys that fit, and then down again. */
export function noteAt(key: MusicKey, place: number): number {
  let note = LOWEST + wrap12(key.root - LOWEST);
  const step = place % (TOP * 2);
  for (let left = Math.min(step, TOP * 2 - step); left > 0; ) if (fits(key, ++note)) left--;
  return note;
}

/** What the song sounds like right now, also when it's played faster or higher. */
export function keyNow(): { key: MusicKey; cents: number } {
  const { localPlaying, along, track } = usePlayerStore.getState();
  const own = readKey(track ? localPlaying()?.key : undefined);
  return (own && (along()?.key(own) ?? { key: own, cents: 0 })) ?? { key: C_MAJOR, cents: 0 };
}

let bells: Instrument | null = null;
let idle = 0;

/** As loud as the player. Null while it's muted, or where there's no sound. */
function open(): { bells: Instrument; volume: number } | null {
  const volume = (usePlayerStore.getState().volumePercent / 100) * LOUDNESS;
  if (volume <= 0) return null;
  window.clearTimeout(idle);
  idle = window.setTimeout(closeShelf, IDLE_MS);
  try {
    bells ??= new Instrument();
  } catch {
    return null;
  }
  bells.setVolume(volume);
  return { bells, volume };
}

/** Plays the notes at these places, one right after the other. */
export function playShelf(places: readonly number[]) {
  const sound = open();
  if (!sound) return;
  const { key, cents } = keyNow();
  places.forEach((place, i) => window.setTimeout(() => bells === sound.bells && bells.play(noteAt(key, place), "bells", { cents, strength: 0.6 }), i * 150));
}

/** Makes one of the small noises, as loud as the player. */
export function makeNoise(noise: (context: BaseAudioContext, to: AudioNode) => void = purr) {
  const sound = open();
  if (!sound) return;
  const { context } = sound.bells;
  sound.bells.wake();
  const level = new GainNode(context, { gain: sound.volume });
  level.connect(context.destination);
  noise(context, level);
}

export function closeShelf() {
  window.clearTimeout(idle);
  bells?.close();
  bells = null;
}
