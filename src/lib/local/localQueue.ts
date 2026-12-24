export type LocalRepeat = "off" | "context" | "track";

/** A whole queue as plain data. Songs are listed once, in their original order, and the rest are positions in that list. */
export interface QueueSnapshot<T> {
  songs: T[];
  history: number[];
  current: number;
  upcoming: number[];
  shuffle: boolean;
  repeat: LocalRepeat;
}

/** Songs taken out of or moved within Up next, with enough to put them back. */
interface Edit<T> {
  songs: T[];
  moved: boolean;
  /** The song that came right after them, which finds the place again once others have played. */
  before: T | undefined;
  index: number;
  /** Every loaded track before the edit. */
  all: T[];
}

const UNDO_LIMIT = 20;
/** How many played songs a snapshot keeps, since the history grows for as long as a queue repeats. */
const HISTORY_KEPT = 1000;

/** Playback order for local files: what has played, what is playing, and what comes next. */
export class LocalQueue<T> {
  current: T | null = null;
  upcoming: T[] = [];
  history: T[] = [];
  shuffle = false;
  repeat: LocalRepeat = "off";
  /** Goes up whenever the order or the current song changes. */
  revision = 0;
  /** Every loaded track in its original order. */
  private all: T[] = [];
  private random: () => number;
  /** The order after the last song while repeating, once something looked ahead to it. */
  private nextLap: T[] | null = null;
  private edits: Edit<T>[] = [];

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** Starts a new queue. With `startIndex`, that track plays first and the ones before it count as played. */
  load(tracks: T[], startIndex?: number): T | null {
    this.all = [...tracks];
    this.edits = [];
    this.changed();
    this.history = [];
    if (startIndex !== undefined && startIndex in tracks) {
      const before = tracks.slice(0, startIndex);
      const after = tracks.slice(startIndex + 1);
      this.current = tracks[startIndex];
      if (this.shuffle) {
        this.upcoming = this.arrange([...before, ...after]);
      } else {
        this.history = before;
        this.upcoming = after;
      }
      return this.current;
    }
    this.upcoming = this.arrange(tracks);
    this.current = this.upcoming.shift() ?? null;
    return this.current;
  }

  append(tracks: T[]) {
    this.all = [...this.all, ...tracks];
    this.changed();
    this.upcoming = [...this.upcoming, ...this.arrange(tracks)];
  }

  /** Plays these right after the current track, in the given order even while shuffling. */
  playNext(tracks: T[]) {
    const at = this.current === null ? -1 : this.all.indexOf(this.current);
    this.all = [...this.all.slice(0, at + 1), ...tracks, ...this.all.slice(at + 1)];
    this.changed();
    this.upcoming = [...tracks, ...this.upcoming];
  }

  clear() {
    this.load([]);
  }

  /** Empties Up next and lets the current track finish. */
  clearUpcoming() {
    if (this.upcoming.length === 0) return;
    this.remember({ songs: this.upcoming, moved: false, before: undefined, index: 0 });
    this.upcoming = [];
    // The songs before it go too, or repeating would bring them back
    this.all = this.current === null ? [] : [this.current];
    this.changed();
  }

  get canUndo(): boolean {
    return this.edits.length > 0;
  }

  /** Takes back the last removal, move or clearing of Up next. Songs that played since then stay played. */
  undo() {
    const edit = this.edits.pop();
    if (!edit) return;
    let songs = edit.songs;
    if (edit.moved) {
      songs = songs.filter((t) => this.upcoming.includes(t));
      this.upcoming = this.upcoming.filter((t) => !songs.includes(t));
    } else {
      // Songs added since then come after the ones that were there
      const known = new Set(edit.all);
      this.all = [...edit.all, ...this.all.filter((t) => !known.has(t))];
    }
    const found = edit.before === undefined ? -1 : this.upcoming.indexOf(edit.before);
    const at = found >= 0 ? found : Math.min(edit.index, this.upcoming.length);
    this.upcoming = [...this.upcoming.slice(0, at), ...songs, ...this.upcoming.slice(at)];
    this.changed();
  }

  snapshot(): QueueSnapshot<T> | null {
    if (this.current === null) return null;
    const position = new Map(this.all.map((t, i) => [t, i]));
    const songs = [...this.all];
    const at = (track: T) => {
      let i = position.get(track);
      if (i === undefined) {
        i = songs.push(track) - 1;
        position.set(track, i);
      }
      return i;
    };
    return {
      // Songs that were taken out can still be in the history. Only the rest is worth keeping.
      history: this.history.slice(-HISTORY_KEPT).filter((t) => position.has(t)).map(at),
      current: at(this.current),
      upcoming: this.upcoming.map(at),
      songs,
      shuffle: this.shuffle,
      repeat: this.repeat,
    };
  }

  restore({ songs, history, current, upcoming, shuffle, repeat }: QueueSnapshot<T>): T | null {
    this.load(songs);
    this.shuffle = shuffle;
    this.repeat = repeat;
    this.history = history.map((i) => songs[i]);
    this.current = songs[current] ?? null;
    this.upcoming = upcoming.map((i) => songs[i]);
    return this.current;
  }

  /** `auto` means the track ended by itself, which is when "repeat one" applies. */
  next(auto = false): T | null {
    if (auto && this.repeat === "track" && this.current) return this.current;
    if (this.upcoming.length === 0) {
      if (this.repeat !== "context") return null;
      this.upcoming = this.nextLap ?? this.arrange(this.all);
    }
    this.changed();
    if (this.current) this.history.push(this.current);
    this.current = this.upcoming.shift() ?? null;
    return this.current;
  }

  /** The track `next()` would move to. */
  peekNext(auto = false): T | null {
    if (auto && this.repeat === "track" && this.current) return this.current;
    if (this.upcoming.length > 0) return this.upcoming[0];
    if (this.repeat !== "context") return null;
    this.nextLap ??= this.arrange(this.all);
    return this.nextLap[0] ?? null;
  }

  previous(): T | null {
    const prev = this.history.pop();
    if (!prev) return null;
    this.changed();
    if (this.current) this.upcoming.unshift(this.current);
    this.current = prev;
    return prev;
  }

  /** Plays an upcoming track, passing over the ones before it. */
  jumpTo(index: number): T | null {
    if (!this.upcoming[index]) return null;
    this.changed();
    if (this.current) this.history.push(this.current);
    const passed = this.upcoming.splice(0, index + 1);
    this.current = passed.pop()!;
    this.history.push(...passed);
    return this.current;
  }

  removeAt(index: number) {
    if (!(index in this.upcoming)) return;
    const removed = this.upcoming[index];
    this.remember({ songs: [removed], moved: false, before: this.upcoming[index + 1], index });
    this.upcoming = this.upcoming.filter((_, i) => i !== index);
    this.all = this.all.filter((t) => t !== removed);
    this.changed();
  }

  /** Drops the current track for good, e.g. because it cannot be played. */
  discardCurrent(): T | null {
    this.all = this.all.filter((t) => t !== this.current);
    this.changed();
    this.current = null;
    return this.next();
  }

  move(from: number, to: number) {
    if (from === to || !this.upcoming[from] || !this.upcoming[to]) return;
    this.remember({ songs: [this.upcoming[from]], moved: true, before: this.upcoming[from + 1], index: from });
    this.changed();
    this.upcoming.splice(to, 0, this.upcoming.splice(from, 1)[0]);
  }

  setShuffle(on: boolean) {
    this.shuffle = on;
    this.changed();
    if (on) {
      this.upcoming = this.arrange(this.upcoming);
    } else {
      // Carry on from the current track, and leave the ones before it for last
      const position = new Map(this.all.map((t, i) => [t, i]));
      const start = this.current === null ? 0 : position.get(this.current) ?? 0;
      const distance = (t: T) => ((position.get(t) ?? 0) - start + this.all.length) % this.all.length;
      this.upcoming.sort((a, b) => distance(a) - distance(b));
    }
  }

  private changed() {
    this.revision++;
    this.nextLap = null;
  }

  private remember(edit: Omit<Edit<T>, "all">) {
    this.edits = [...this.edits, { ...edit, all: this.all }].slice(-UNDO_LIMIT);
  }

  private arrange(tracks: T[]): T[] {
    const list = [...tracks];
    if (!this.shuffle) return list;
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }
}
