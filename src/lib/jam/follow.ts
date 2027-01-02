/** Keeps this computer's player where the Jam is. Knows players only through `JamPlayer`, so it can be tested without one. */
import { type HasSong, type JamPlaying, type JamSong, positionAt } from "./protocol";

/** Nobody notices less than this over a call, and correcting it would. */
export const DRIFT_MS = 1200;
/** Time for a jump to arrive before looking again. */
const COOL_DOWN_MS = 8000;
/** A player that hasn't done what it was told by now is told again. */
const RETRY_MS = 3000;
/** Copies end a little earlier or later than the shared length. */
const ENDING_MS = 2500;

export interface Look {
  /** Where everyone should be. */
  room: { playing: boolean; positionMs: number; rate?: number };
  /** Where this player is. */
  mine: { playing: boolean; positionMs: number; durationMs: number; speed?: number };
  now: number;
  /** When the player was last told to play or pause. */
  toldAt: number;
  /** It has done that since, so any difference comes from the person. */
  settled: boolean;
  fixedAt: number;
  /** Jumps in a row that didn't help. */
  misses: number;
}

export type Step = "ok" | "wait" | "play" | "pause" | "seek" | "changed";

/** What to do about the difference between this player and the Jam. */
export function nextStep({ room, mine, now, toldAt, settled, fixedAt, misses }: Look): Step {
  const ending = mine.durationMs > 0 && room.positionMs > mine.durationMs - ENDING_MS;
  if (mine.playing !== room.playing) {
    // This copy is a little shorter, and the next song is about to come
    if (room.playing && ending) return "wait";
    if (settled) return "changed";
    if (now - toldAt < RETRY_MS) return "wait";
    return room.playing ? "play" : "pause";
  }
  if (!room.playing || ending) return "ok";
  // At another speed than everyone it would jump all the time. The Jam page offers to go back.
  if (Math.abs((mine.speed ?? 1) - (room.rate ?? 1)) > 0.005) return "ok";
  if (Math.abs(mine.positionMs - room.positionMs) <= DRIFT_MS) return "ok";
  // A player that keeps landing elsewhere is left alone for longer each time
  return now - fixedAt < COOL_DOWN_MS * 2 ** Math.min(misses, 3) ? "wait" : "seek";
}

export type CopySource = "library" | "server" | "guest" | "spotify" | "other";
/** Glint plays these itself, so it knows at once what happens to them. */
export const isGlintCopy = (source: CopySource | null | undefined) => source === "library" || source === "server" || source === "guest";
export interface Copy {
  source: CopySource;
}

export interface JamPlayer<C extends Copy> {
  /** This person's own copy, or null when there is none. */
  find(song: JamSong): Promise<C | null>;
  /** The same song in another app that Glint follows, if it happens to play there. */
  heard(song: JamSong): C | null;
  load(copy: C): Promise<void>;
  /** Whether that copy is what's open in the player now. */
  isOpen(copy: C): boolean;
  look(): Look["mine"];
  setPlaying(on: boolean): void;
  seek(positionMs: number): void;
}

/** "own" means that the person paused or plays something else, so the Jam goes on without them until they come back. */
export type Following = "jam" | "paused" | "own";

export interface FollowState {
  /** The song that this is about. */
  songId: number | null;
  has: HasSong;
  source: CopySource | null;
  following: Following;
}

interface Hooks {
  onChange(state: FollowState): void;
  /** Someone used their keyboard's media keys. True when that counts for everyone. */
  onToggle(playing: boolean): boolean;
}

/** Another song may show for a moment between two songs. */
const ELSEWHERE_MS = 4000;
const LATE_MS = 2500;
/** A song that isn't in the player by now won't come. */
const OPEN_MS = 8000;
/** A song that still doesn't play after being told this often can't, such as a broken file. */
const MAX_TOLD = 4;

export class JamFollower<C extends Copy> {
  state: FollowState = { songId: null, has: "looking", source: null, following: "jam" };
  private now: JamPlaying | null = null;
  private copy: C | null = null;
  private loading = false;
  /** What the player was last told to open. */
  private told: C | null = null;
  /** The copy was seen in the player, so when it's gone the person chose something else. */
  private opened = false;
  private loadedAt: number | null = null;
  /** The Jam opened something in this player, so it may also pause it. */
  private led = false;
  /** A song that isn't wanted anymore, but may still open. */
  private stray: { copy: C; until: number } | null = null;
  private toldAt = 0;
  private toldToPlay = 0;
  private settled = false;
  private fixedAt = 0;
  private misses = 0;
  private elsewhereSince: number | null = null;
  private changedSince: number | null = null;
  private seeking = false;
  private stopped = false;
  /** Someone holds the record still or turns it back. */
  private resting = false;
  /** How far the server's time is ahead of this computer's. */
  private skew = 0;

  constructor(private readonly player: JamPlayer<C>, private readonly hooks: Hooks) {}

  /** The Jam plays, pauses, jumps or goes on to another song. `time` is the server's. */
  update(now: JamPlaying | null, time: number) {
    const before = this.now;
    this.now = now;
    this.skew = time - Date.now();
    if (now?.song.id !== before?.song.id) {
      // With nothing left to play, Spotify would go on with songs of its own
      if (!now && this.leads() && this.player.look().playing) this.player.setPlaying(false);
      this.watchStray();
      this.copy = null;
      this.opened = false;
      this.loadedAt = null;
      this.elsewhereSince = null;
      // The same song may follow itself, and then nothing has to be opened
      this.expectChange();
      this.set({ songId: now?.song.id ?? null, has: "looking", source: null });
      if (now) void this.search(now.song);
    } else if (now && before && (now.playing !== before.playing || now.at !== before.at || now.rate !== before.rate)) {
      this.expectChange();
    }
    this.align(time);
  }

  /** Called every second or so. */
  align(time: number, clock = Date.now()) {
    const { now, copy, player } = this;
    this.skew = time - clock;
    if (this.stopped || this.loading || this.seeking || this.resting) return;
    this.stopStray(clock);
    if (!now || !copy) return;
    const room = { playing: now.playing, positionMs: positionAt(now, time), rate: now.rate };
    if (this.state.following === "own") return;
    if (this.state.following === "paused") {
      // Pressing play is enough to come back
      if (player.isOpen(copy) && player.look().playing && now.playing) this.rejoin(time);
      return;
    }
    if (!player.isOpen(copy)) {
      if (!this.opened) {
        // Opening a song also starts it, so a paused Jam waits
        if (this.loadedAt === null) {
          if (!now.playing) return;
          this.stray = null;
          void this.load(copy);
        } else if (clock - this.loadedAt > OPEN_MS) {
          // Such as a song that Spotify doesn't have in this country
          if (player.look().playing) player.setPlaying(false);
          this.lost();
        }
        return;
      }
      if (copy.source === "other") return this.lost();
      this.elsewhereSince ??= clock;
      const left = now.song.durationMs - room.positionMs;
      if (clock - this.elsewhereSince <= ELSEWHERE_MS || left <= ELSEWHERE_MS) return;
      if (player.look().playing) this.set({ following: "own" });
      // The player gave up, such as on a broken file
      else this.lost();
      return;
    }
    this.opened = true;
    this.elsewhereSince = null;

    const mine = player.look();
    if (mine.playing) this.toldToPlay = 0;
    if (mine.playing === room.playing) this.settled = true;
    else if (this.settled && !isGlintCopy(copy.source)) {
      // Other players report late, and stop for a moment between songs
      this.changedSince ??= clock;
      if (clock - this.changedSince < LATE_MS) return;
    }
    if (mine.playing === room.playing) this.changedSince = null;
    const step = nextStep({ room, mine, now: clock, toldAt: this.toldAt, settled: this.settled, fixedAt: this.fixedAt, misses: this.misses });
    if (step === "ok") this.misses = 0;
    else if (step === "play" || step === "pause") {
      this.toldAt = clock;
      if (step === "play" && ++this.toldToPlay > MAX_TOLD) return this.lost();
      player.setPlaying(step === "play");
    } else if (step === "seek") {
      this.fixedAt = clock;
      this.misses++;
      player.seek(room.positionMs);
    } else if (step === "changed") {
      // Waits for the server's answer before it counts as a difference again
      this.settled = false;
      this.toldAt = clock;
      if (!this.hooks.onToggle(mine.playing)) {
        if (mine.playing) player.setPlaying(false);
        else this.set({ following: "paused" });
      }
    }
  }

  /** The person moves through the song for everyone. Until they're done and the server has answered, nothing moves them back. */
  seeks(on: boolean) {
    this.expectChange();
    this.seeking = on;
    if (on) return;
    this.toldAt = Date.now();
    this.fixedAt = Date.now();
    // The next song may have come on meanwhile
    this.align(Date.now() + this.skew);
  }

  /** While the song itself is held or turned back, it's nowhere near its place. */
  rests(on: boolean) {
    if (this.resting === on) return;
    this.resting = on;
    if (!on) this.expectChange();
  }

  /** The person paused only for themselves. */
  pause() {
    if (this.leads()) this.player.setPlaying(false);
    else this.watchStray();
    this.set({ following: "paused" });
  }

  /** The player couldn't play its file. It stands still then, which would look as if the person had paused. */
  failed() {
    const { copy } = this;
    if (this.state.following === "jam" && isGlintCopy(copy?.source)) this.lost();
  }

  /** Back to where everyone is. */
  rejoin(time: number) {
    this.set({ following: "jam" });
    this.stray = null;
    this.elsewhereSince = null;
    this.opened = false;
    this.loadedAt = null;
    this.expectChange();
    // They may have got the song since
    if (this.now && !this.copy) void this.search(this.now.song);
    this.align(time);
  }

  /** Looks again, such as when another app starts to play the song that was missing. */
  lookAgain() {
    // One that stands still may be the broken copy from before
    const missing = this.now && !this.copy && this.state.has === "no" && this.player.look().playing;
    const copy = this.now && missing ? this.player.heard(this.now.song) : null;
    if (!copy) return;
    this.copy = copy;
    this.opened = true;
    this.settled = false;
    this.toldAt = Date.now();
    this.set({ has: "yes", source: copy.source });
  }

  stop() {
    this.stopped = true;
    this.now = null;
  }

  /** The player is somewhere else now, and that isn't because the person pressed something. */
  private expectChange() {
    this.settled = false;
    this.toldAt = 0;
    this.toldToPlay = 0;
    this.fixedAt = 0;
    this.misses = 0;
    this.changedSince = null;
  }

  /** Whether the player does what the Jam does. */
  private leads(): boolean {
    return this.state.following === "jam" && this.copy !== null && this.player.isOpen(this.copy);
  }

  /** The song was told to open, and nothing can take that back. */
  private watchStray() {
    if (this.told && !this.opened && (this.loading || this.loadedAt !== null)) this.stray = { copy: this.told, until: Date.now() + OPEN_MS };
  }

  /** Pauses such a song once it's there. When the next one is about to open, that ends it too. */
  private stopStray(clock: number) {
    const { stray, copy, now, player } = this;
    if (!stray) return;
    if (clock > stray.until || this.state.following === "own") this.stray = null;
    else if (player.isOpen(stray.copy) && player.look().playing && !(this.state.following === "jam" && copy && now?.playing)) {
      this.stray = null;
      player.setPlaying(false);
    }
  }

  private lost() {
    this.copy = null;
    this.opened = false;
    this.loadedAt = null;
    this.set({ has: "no", source: null });
  }

  private set(change: Partial<FollowState>) {
    const next = { ...this.state, ...change };
    if ((Object.keys(next) as (keyof FollowState)[]).every((key) => next[key] === this.state[key])) return;
    this.state = next;
    this.hooks.onChange(next);
  }

  private async search(song: JamPlaying["song"]) {
    const copy = await this.player.find(song).catch(() => null);
    if (this.stopped || this.now?.song.id !== song.id || this.copy) return;
    this.copy = copy;
    if (!copy) {
      // The last song shouldn't start over while everyone hears another one
      if (this.led && this.state.following === "jam" && this.player.look().playing) this.player.setPlaying(false);
      this.led = false;
      return this.set({ has: "no", source: null });
    }
    this.set({ has: "yes", source: copy.source });
    this.align(Date.now() + this.skew);
  }

  private async load(copy: C) {
    this.loading = true;
    this.told = copy;
    try {
      await this.player.load(copy);
      this.led = true;
      if (this.stray) this.stray.until = Date.now() + OPEN_MS;
      if (this.copy === copy) {
        this.loadedAt = Date.now();
        this.settled = false;
        // The Jam may have paused meanwhile
        this.toldAt = this.now?.playing ? Date.now() : 0;
        // A song that began a while ago is caught up with right after it opens
        this.fixedAt = 0;
        this.misses = 0;
      }
    } catch {
      if (this.copy === copy) this.lost();
    }
    this.loading = false;
    // Another song may be on by now
    this.align(Date.now() + this.skew);
  }
}
