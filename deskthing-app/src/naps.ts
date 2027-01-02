// Who falls asleep on the cover when nobody touches the Car Thing for long enough.
export type Nap = "luna" | "bunnies";

export interface NapSong {
  id: string;
  album: string;
  shuffled: boolean;
  durationMs: number;
}

/** About an album: nobody knows here how many songs it has. */
const SONGS = 6;
const LONG_ENOUGH_MS = 25 * 60_000;
/** With fewer, it's an album on shuffle. */
const ALBUMS = 3;

const KEPT = 60;

export class Naps {
  asleep: Nap | null = null;
  private playing: { song: NapSong; at: number; alone: boolean } | null = null;
  /** The songs before it that nobody disturbed, and how long they played. */
  private heard: (NapSong & { ms: number })[] = [];

  /** What plays now. The same song can come again with shuffle changed. */
  song(song: NapSong | null, now: number): Nap | null {
    const before = this.playing;
    if (song && song.id === before?.song.id) {
      before.song = song;
      return this.asleep;
    }
    // No longer than the song itself, so a night on pause doesn't count
    if (before?.alone) this.heard.push({ ...before.song, ms: Math.min(now - before.at, before.song.durationMs || Infinity) });
    this.heard = this.heard.slice(-KEPT);
    this.playing = song && { song, at: now, alone: true };
    this.asleep = this.asleep ?? this.who();
    return this.asleep;
  }

  /** Someone turned the dial, pressed a button or touched the screen. */
  touched() {
    this.asleep = null;
    this.heard = [];
    if (this.playing) this.playing.alone = false;
  }

  private who(): Nap | null {
    const album = this.heard[this.heard.length - 1]?.album;
    if (album && this.albumsAlone((song) => song.album === album)) return "luna";
    return this.albumsAlone((song) => song.shuffled) >= ALBUMS ? "bunnies" : null;
  }

  /** From how many albums the last songs came that all fit, or 0 when they're too few. */
  private albumsAlone(fits: (song: NapSong) => boolean): number {
    const songs = new Set<string>();
    const albums = new Set<string>();
    let ms = 0;
    for (const song of this.heard.slice().reverse()) {
      if (!fits(song)) break;
      songs.add(song.id);
      albums.add(song.album);
      ms += song.ms;
    }
    return songs.size >= SONGS && ms >= LONG_ENOUGH_MS ? albums.size : 0;
  }
}
