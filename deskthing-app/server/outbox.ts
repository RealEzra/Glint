// Decides what the Car Thing has to hear again. The cover and all lyrics are big, and its USB and memory are small.
import type { Playback } from "./desktop";

/** What DeskThing's own player can't work out by itself: a jump of more than this. */
const JUMP_MS = 2000;

const same = (a: object | null, b: object | null) =>
  a === b || Boolean(a && b && Object.keys({ ...a, ...b }).every((key) => a[key as keyof typeof a] === b[key as keyof typeof b]));

export class Outbox<State extends Playback & { lyrics: unknown[] }> {
  private sent: Pick<State, "track" | "lyrics"> | null = null;
  private song = "";
  private cover: string | null = null;
  private place = { positionMs: 0, at: 0, playing: false };

  /** The state without the song and the lyrics when they're still the ones that were sent. */
  state(state: State): Partial<State> {
    const { track, lyrics, ...rest } = state;
    const before = this.sent;
    this.sent = { track, lyrics };
    return {
      ...rest,
      ...((!before || !same(before.track, track)) && { track }),
      ...((!before || before.lyrics !== lyrics) && { lyrics }),
    } as Partial<State>;
  }

  /** Everything goes along with the next state, for a page that just opened. */
  forget() {
    this.sent = null;
    this.song = "";
  }

  /** Whether DeskThing's own player needs the song again, which it always gets with its cover. */
  songChanged(state: State, source: string, now: number): boolean {
    const { track, isPlaying, positionMs, volume, shuffle, repeat, canShuffle, statusText } = state;
    const song = JSON.stringify([{ ...track, coverUrl: null }, isPlaying, volume, shuffle, repeat, canShuffle, statusText, source]);
    const cover = track?.coverUrl ?? null;
    const { place } = this;
    const expected = place.positionMs + (place.playing ? now - place.at : 0);
    if (song === this.song && cover === this.cover && Math.abs(positionMs - expected) < JUMP_MS) return false;
    this.song = song;
    this.cover = cover;
    this.place = { positionMs, at: now, playing: isPlaying };
    return true;
  }
}
