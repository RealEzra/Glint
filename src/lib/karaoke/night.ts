/** Karaoke night: phones put songs on a list, the TV shows who's next and the words. The rules only, so songs, sound and the time come from outside. */
import type { LocalTrack } from "@/lib/local/types";
import { QuizProblem, readName } from "@/lib/quiz/party";

export const MOST_SINGERS = 12;
/** Songs that one person can have on the list at the same time. */
export const MOST_WAITING = 3;
/** Half steps up or down. */
export const MOST_STEPS = 6;
/** Time to get up and find the microphone. */
export const NEXT_MS = 20_000;
export const APPLAUSE_MS = 10_000;
/** The same as in the quiz: without a TV nobody sees the words. */
export const NO_SCREEN_MS = 20_000;
/** Someone who went home makes room, but only when someone else wants to sing. */
const GONE_AFTER_MS = 10 * 60_000;
/** A file that can't be played stays silent. */
const SILENT_MS = 8000;

/** Checked by src-tauri/src/karaoke.rs. */
export type KaraokeAction =
  | { type: "open" }
  | { type: "close" }
  /** To whatever comes next: who sings, their song, the applause. */
  | { type: "next" }
  | { type: "join"; name: string }
  | { type: "leave" }
  /** `song` is the library's ID for it, as phones know it. */
  | { type: "sing"; song: string; key: number }
  | { type: "drop"; entry: number }
  | { type: "key"; entry: number; key: number }
  | { type: "voice"; quiet: boolean }
  | { type: "clap"; times: number };

export interface EntryView {
  id: number;
  /** The place in `singers`. */
  singer: number;
  title: string;
  artist: string;
  cover: string | null;
  key: number;
}

export interface KaraokeView {
  on: true;
  phase: "lobby" | "next" | "singing" | "applause";
  singers: { name: string; color: number }[];
  /** The place in `singers` of whoever asked. */
  you: number | null;
  /** Who sings, or is about to, or just did. */
  now: EntryView | null;
  /** Everyone after that, in order. */
  list: EntryView[];
  leftMs: number;
  /** How often each of the singers clapped for this song. */
  claps: number[];
  /** Whether the singer on the record is turned down. */
  quiet: boolean;
  problem: string;
}

/** A song that someone chose, as the library has it. */
export interface ChosenSong {
  track: LocalTrack;
  cover: string | null;
}

export interface KaraokeTools {
  /** Whether there are words with times for it. Null when nobody could be asked. */
  hasWords: (track: LocalTrack) => Promise<boolean | null>;
  play: (track: LocalTrack) => void;
  pause: () => void;
  /** How it should sound while someone sings. */
  sound: (sound: { key: number; quiet: boolean }) => void;
  /** Everything as it was before. */
  restore: () => void;
  /** Whether the song that was put on is heard. */
  hears: () => boolean;
  now: () => number;
}

interface Singer {
  player: string;
  name: string;
  color: number;
  seenAt: number;
  /** Songs they sang already. */
  sung: number;
}

interface Entry extends ChosenSong {
  id: number;
  singer: Singer;
  key: number;
  turn: number;
}

/** Everyone's first song comes before anyone's second, and so on. Within a turn, whoever was first is first. */
export const inTurn = <T extends { turn: number; id: number }>(list: readonly T[]): T[] => [...list].sort((a, b) => a.turn - b.turn || a.id - b.id);

const inReach = (key: number) => Math.max(-MOST_STEPS, Math.min(MOST_STEPS, Math.round(key)));

export class KaraokeNight {
  private phase: KaraokeView["phase"] = "lobby";
  private singers: Singer[] = [];
  private list: Entry[] = [];
  private now: Entry | null = null;
  private claps = new Map<Singer, number>();
  private quiet = true;
  private endsAt = 0;
  private silentSince: number | null = null;
  private problem = "";
  private screenAt: number;
  private ids = 0;
  private turn = 0;
  /** Someone sang already, so the next song doesn't wait for everyone to be there. */
  private going = false;
  over = false;

  constructor(private readonly tools: KaraokeTools) {
    this.screenAt = tools.now();
  }

  look(player: string | null, screen: boolean): KaraokeView {
    const now = this.tools.now();
    if (screen) this.screenAt = now;
    const me = this.singers.find((s) => s.player === player);
    if (me) me.seenAt = now;
    this.tick();
    return {
      on: true,
      phase: this.phase,
      singers: this.singers.map(({ name, color }) => ({ name, color })),
      you: me ? this.singers.indexOf(me) : null,
      now: this.now && this.show(this.now),
      list: this.list.map(this.show),
      leftMs: this.phase === "next" || this.phase === "applause" ? Math.max(0, this.endsAt - now) : 0,
      claps: this.singers.map((s) => this.claps.get(s) ?? 0),
      quiet: this.quiet,
      problem: this.problem,
    };
  }

  tick() {
    const now = this.tools.now();
    if (this.over) return;
    if (now - this.screenAt > NO_SCREEN_MS) return this.close();
    if (this.phase === "next" && now >= this.endsAt) this.sing();
    else if (this.phase === "applause" && now >= this.endsAt) this.call();
    else if (this.phase === "singing" && this.silentSince !== null) {
      if (this.tools.hears()) this.silentSince = null;
      else if (now - this.silentSince > SILENT_MS) {
        this.problem = `Glint can't play “${this.now?.track.title}”.`;
        this.call();
      }
    }
  }

  /** `choose` looks up the song that a phone asks for. */
  async act(player: string | null, screen: boolean, action: KaraokeAction, choose: (song: string) => ChosenSong): Promise<void> {
    this.tick();
    if (this.over) return;
    const me = this.singers.find((s) => s.player === player);
    if (me) me.seenAt = this.tools.now();
    /** Nobody takes the song away from whoever is singing. */
    const mayLead = screen || player === null || (me !== undefined && (this.now === null || this.now.singer === me));
    switch (action.type) {
      case "open":
        return;
      case "close":
        if (screen || player === null) this.close();
        return;
      case "next":
        if (mayLead) this.next();
        return;
      case "voice":
        if (!mayLead) return;
        this.quiet = action.quiet;
        if (this.phase === "singing") this.sound();
        return;
      case "join":
        return this.join(player, action.name);
      case "leave":
        if (me) this.leave(me);
        return;
      case "sing":
        return this.add(me, choose(action.song), action.key);
      case "drop": {
        const entry = this.list.find((e) => e.id === action.entry);
        if (entry && (screen || player === null || entry.singer === me)) this.list = this.list.filter((e) => e !== entry);
        return;
      }
      case "key": {
        const entry = [this.now, ...this.list].find((e) => e?.id === action.entry);
        if (!entry || !(screen || player === null || entry.singer === me)) return;
        entry.key = inReach(action.key);
        if (entry === this.now && this.phase === "singing") this.sound();
        return;
      }
      case "clap":
        // Nobody claps for themselves
        if (me && this.phase === "applause" && this.now?.singer !== me) this.claps.set(me, (this.claps.get(me) ?? 0) + action.times);
    }
  }

  /** The song that was put on is over, or someone played another one. */
  songEnded() {
    if (this.phase === "singing" && this.silentSince === null) this.applaud();
  }

  close() {
    if (this.over) return;
    this.over = true;
    if (this.phase === "singing") this.tools.pause();
    this.tools.restore();
  }

  private show = ({ id, singer, track, cover, key }: Entry): EntryView => ({ id, singer: this.singers.indexOf(singer), title: track.title, artist: track.artist, cover, key });

  private sound() {
    if (this.now) this.tools.sound({ key: this.now.key, quiet: this.quiet });
  }

  private next() {
    if (this.phase === "next") this.sing();
    else if (this.phase === "singing") {
      this.tools.pause();
      this.applaud();
    } else {
      if (this.list.length === 0 && this.phase === "lobby") throw new QuizProblem("Someone has to choose a song first.");
      this.call();
    }
  }

  /** Shows who's next, or waits for someone to choose a song. */
  private call() {
    if (this.now && this.phase === "singing") this.tools.pause();
    this.claps.clear();
    this.silentSince = null;
    this.now = this.list.shift() ?? null;
    // Whoever left during their own song
    this.singers = this.singers.filter((s) => s.player !== "");
    if (!this.now) {
      this.phase = "lobby";
      return;
    }
    this.going = true;
    this.turn = Math.max(this.turn, this.now.turn);
    this.phase = "next";
    this.endsAt = this.tools.now() + NEXT_MS;
  }

  private sing() {
    if (!this.now) return;
    this.problem = "";
    this.phase = "singing";
    this.silentSince = this.tools.now();
    this.now.singer.sung++;
    this.sound();
    this.tools.play(this.now.track);
  }

  private applaud() {
    this.phase = "applause";
    this.claps.clear();
    this.endsAt = this.tools.now() + APPLAUSE_MS;
  }

  private join(player: string | null, typed: string) {
    if (player === null) throw new QuizProblem("This screen shows the words. Join with a phone.");
    const name = readName(typed);
    if (!name) throw new QuizProblem("Type your name first.");
    // Back while the song they left is still on
    const left = this.singers.find((s) => s.player === "" && s.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (left && !this.singers.some((s) => s.player === player)) left.player = player;
    if (this.singers.some((s) => s.player !== player && s.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new QuizProblem("Someone already has that name.");
    const now = this.tools.now();
    const me = this.singers.find((s) => s.player === player);
    if (me) {
      me.name = name;
      return;
    }
    if (this.singers.length >= MOST_SINGERS) {
      const gone = this.singers.filter((s) => now - s.seenAt > GONE_AFTER_MS && s !== this.now?.singer).sort((a, b) => a.seenAt - b.seenAt)[0];
      if (!gone) throw new QuizProblem(`The list is full. Up to ${MOST_SINGERS} people can sing.`);
      this.leave(gone);
    }
    // The one that the fewest others have
    const used = (color: number) => this.singers.filter((s) => s.color === color).length;
    const color = [0, 1, 2, 3, 4, 5].reduce((best, c) => (used(c) < used(best) ? c : best));
    this.singers.push({ player, name, color, seenAt: now, sung: 0 });
  }

  private leave(singer: Singer) {
    this.list = this.list.filter((e) => e.singer !== singer);
    const sings = this.now?.singer === singer;
    if (sings && this.phase === "next") this.call();
    // Their song goes on without them, and the applause is still for them
    else if (sings) {
      singer.player = "";
      return;
    }
    this.singers = this.singers.filter((s) => s !== singer);
  }

  private async add(me: Singer | undefined, song: ChosenSong, key: number) {
    if (!me) throw new QuizProblem("Type your name first.");
    const check = () => {
      if (this.list.filter((e) => e.singer === me).length >= MOST_WAITING) throw new QuizProblem(`You have ${MOST_WAITING} songs on the list already. Sing one first.`);
      if ([this.now, ...this.list].some((e) => e?.track.path === song.track.path)) throw new QuizProblem("That song is on the list already.");
    };
    check();
    if ((await this.tools.hasWords(song.track)) === false) throw new QuizProblem("Glint has no words to sing along for that song. Choose another one.");
    if (this.over || !this.singers.includes(me)) return;
    // Someone may have been faster
    check();
    const waiting = this.list.filter((e) => e.singer === me).length + (this.now?.singer === me && this.phase === "next" ? 1 : 0);
    // Whoever comes late doesn't get all of their turns at once
    const turn = Math.max(me.sung + waiting, this.turn);
    const taken = this.list.filter((e) => e.singer === me).map((e) => e.turn);
    this.list = inTurn([...this.list, { ...song, id: ++this.ids, singer: me, key: inReach(key), turn: taken.length > 0 ? Math.max(turn, Math.max(...taken) + 1) : turn }]);
    this.problem = "";
    if (this.phase === "lobby" && this.going) this.call();
  }
}
