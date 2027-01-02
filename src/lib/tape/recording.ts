import { toRef } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";
import { sideMs, type TapeSong } from "@/lib/tape/mixtape";

export interface Heard {
  track: LocalTrack | null;
  isPlaying: boolean;
  positionMs: number;
}

/** Shorter pieces are someone looking for a song. */
const SHORTEST_MS = 3000;
/** This close to its start or end, it's the whole song. */
const WHOLE_MS = 2500;
/** Further than this from where it was, someone jumped. */
const JUMP_MS = 4000;

/** Writes what's played onto one side of a tape, with the places where each song began and ended. */
export class SideRecording {
  private done: TapeSong[];
  private now: { track: LocalTrack; fromMs: number; toMs: number } | null = null;
  private room: number;

  constructor(side: readonly TapeSong[], room: number) {
    this.done = [...side];
    this.room = room;
  }

  /** True once the side is full. */
  hear({ track, isPlaying, positionMs }: Heard): boolean {
    // While the music is paused, so is the tape
    if (!track || !isPlaying) return false;
    const { now } = this;
    if (now?.track.path === track.path && positionMs >= now.toMs - 1000 && positionMs <= now.toMs + JUMP_MS) now.toMs = Math.max(now.toMs, positionMs);
    else {
      this.done = this.songs;
      this.now = { track, fromMs: positionMs < WHOLE_MS ? 0 : Math.round(positionMs), toMs: positionMs };
    }
    return sideMs(this.songs) >= this.room;
  }

  /** What's on the side so far. */
  get songs(): TapeSong[] {
    const { now, done, room } = this;
    if (!now || now.toMs - now.fromMs < SHORTEST_MS) return done;
    const { track, fromMs } = now;
    // The tape runs out in the middle of a song
    const toMs = Math.min(Math.round(now.toMs), fromMs + Math.max(0, room - sideMs(done)));
    const whole = track.durationMs > 0 && toMs >= track.durationMs - WHOLE_MS;
    return [...done, { ...toRef(track), ...(fromMs > 0 && { fromMs }), ...(!whole && { toMs }) }];
  }
}
