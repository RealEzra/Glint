export type LocalRepeat = "off" | "context" | "track";

/** A whole queue as plain data. Songs are listed once, in their original order, and the rest are positions in that list. */
export interface QueueSnapshot<T> {
  songs: T[];
  history: number[];
  /** How many songs at the start of the history nobody heard. Missing in older files. */
  unheard?: number;
  /** Places in the history of songs that a jump passed over. Missing when there are none. */
  passed?: number[];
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
  /** The whole queue from before another one replaced it. */
  last?: LastQueue<T>;
}

/** Where the music was when its queue was replaced. */
export interface Place {
  positionMs: number;
  isPlaying: boolean;
}

interface LastQueue<T> {
  history: T[];
  unheard: number;
  passed: Set<number>;
  current: T;
  upcoming: T[];
  shuffle: boolean;
  place: Place;
  /** What replaced it. Songs that were added after that aren't in here. */
  by: Set<T>;
}

const UNDO_LIMIT = 20;
/** Each one can be a whole library. */
const LAST_QUEUES = 3;
/** Where the edits to the queue that's here now begin. */
const afterLastQueue = (edits: Edit<unknown>[]) => edits.map((e) => Boolean(e.last)).lastIndexOf(true) + 1;
/** How many heard songs a snapshot keeps, since the history grows for as long as a queue repeats. */
const HISTORY_KEPT = 1000;

/** Playback order for local files: what has played, what is playing, and what comes next. */
export class LocalQueue<T> {
  current: T | null = null;
  upcoming: T[] = [];
  history: T[] = [];
  /** How many songs at the start of the history came before the one that was picked. Previous goes back to them, but nobody heard them. */
  unheard = 0;
  /** Places in the history of songs that a jump passed over. Previous goes back to them too, but nobody heard them. */
  private passed = new Set<number>();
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
  /** Songs in a row that couldn't be played, and where each one was among all tracks. */
  private broken: { track: T; index: number }[] = [];

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** Starts a new queue. With `startIndex`, that track plays first, and Previous goes back to the ones before it. */
  load(tracks: T[], startIndex?: number): T | null {
    this.all = [...tracks];
    this.edits = [];
    this.broken = [];
    this.changed();
    this.history = [];
    this.unheard = 0;
    this.passed = new Set();
    if (startIndex !== undefined && startIndex in tracks) {
      const before = tracks.slice(0, startIndex);
      const after = tracks.slice(startIndex + 1);
      this.current = tracks[startIndex];
      if (this.shuffle) {
        this.upcoming = this.arrange([...before, ...after]);
      } else {
        this.history = before;
        this.unheard = before.length;
        this.upcoming = after;
      }
      return this.current;
    }
    this.upcoming = this.arrange(tracks);
    this.current = this.upcoming.shift() ?? null;
    return this.current;
  }

  /** Like `load()`, but Undo can bring back the queue that was there, at its place. */
  replace(tracks: T[], place: Place, startIndex?: number, shuffle = this.shuffle): T | null {
    const { history, unheard, passed, current, upcoming, all } = this;
    let { edits } = this;
    if (current !== null && (upcoming.length > 0 || (this.repeat === "context" && all.length > 1))) {
      const last = { history, unheard, passed, current, upcoming, shuffle: this.shuffle, place, by: new Set(tracks) };
      edits = [...edits, { songs: [], moved: false, before: undefined, index: 0, all, last }];
      const queues = edits.filter((e) => e.last);
      if (queues.length > LAST_QUEUES) edits = edits.slice(edits.indexOf(queues[0]) + 1);
    } else {
      // Nothing gets lost now, so the queue before this one is still the one to go back to
      edits = edits.slice(0, afterLastQueue(edits));
    }
    this.shuffle = shuffle;
    const first = this.load(tracks, startIndex);
    this.edits = edits;
    return first;
  }

  /** Undo stays within the queue that's here now. */
  forgetLastQueues() {
    this.edits = this.edits.slice(afterLastQueue(this.edits));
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

  /**
   * Takes back the last removal, move or clearing of Up next. Songs that played since then stay played.
   * When that brings back a whole queue, it returns where its song was.
   */
  undo(): Place | null {
    const edit = this.edits.pop();
    if (!edit) return null;
    const { last } = edit;
    if (last) {
      // Such as requests from viewers
      const added = this.upcoming.filter((t) => !last.by.has(t));
      this.all = [...edit.all, ...added];
      this.history = last.history;
      this.unheard = last.unheard;
      this.passed = last.passed;
      this.current = last.current;
      this.upcoming = [...last.upcoming, ...added];
      this.shuffle = last.shuffle;
      this.broken = [];
      this.changed();
      return last.place;
    }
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
    return null;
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
    // Songs that were taken out can still be in the history. Only the rest is worth keeping.
    const firstKept = Math.max(this.unheard, this.history.length - HISTORY_KEPT);
    const history: number[] = [];
    const passed: number[] = [];
    let unheard = 0;
    this.history.forEach((track, i) => {
      if (!position.has(track) || (i >= this.unheard && i < firstKept)) return;
      if (i < this.unheard) unheard++;
      if (this.passed.has(i)) passed.push(history.length);
      history.push(at(track));
    });
    return {
      history,
      unheard,
      passed: passed.length > 0 ? passed : undefined,
      current: at(this.current),
      upcoming: this.upcoming.map(at),
      songs,
      shuffle: this.shuffle,
      repeat: this.repeat,
    };
  }

  restore({ songs, history, unheard = 0, passed = [], current, upcoming, shuffle, repeat }: QueueSnapshot<T>): T | null {
    this.load(songs);
    this.shuffle = shuffle;
    this.repeat = repeat;
    this.history = history.map((i) => songs[i]);
    this.unheard = Math.min(unheard, history.length);
    this.passed = new Set(passed);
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
      // They're all in this round. That doesn't mean that anyone heard them in the last one.
      for (let i = 0; i < this.unheard; i++) this.passed.add(i);
      this.unheard = 0;
    }
    this.changed();
    if (this.current) this.history.push(this.current);
    this.current = this.upcoming.shift() ?? null;
    return this.current;
  }

  /** Makes a song the current one, wherever it is. For one that plays already, next to the one before it. */
  lead(track: T) {
    if (track === this.current) return;
    if (this.peekNext(false) === track) return void this.next(false);
    if (this.current !== null) this.history.push(this.current);
    if (!this.all.includes(track)) {
      const at = this.current === null ? -1 : this.all.indexOf(this.current);
      this.all = [...this.all.slice(0, at + 1), track, ...this.all.slice(at + 1)];
    }
    this.upcoming = this.upcoming.filter((t) => t !== track);
    this.current = track;
    this.changed();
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
    this.passed.delete(this.history.length);
    this.unheard = Math.min(this.unheard, this.history.length);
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
    for (const track of passed) this.passed.add(this.history.push(track) - 1);
    return this.current;
  }

  /** The last songs that were really played, newest first. */
  recent(most: number): T[] {
    const found: T[] = [];
    for (let i = this.history.length - 1; i >= this.unheard && found.length < most; i--) {
      if (!this.passed.has(i)) found.push(this.history[i]);
    }
    return found;
  }

  removeAt(index: number) {
    if (!(index in this.upcoming)) return;
    const removed = this.upcoming[index];
    this.remember({ songs: [removed], moved: false, before: this.upcoming[index + 1], index });
    this.upcoming = this.upcoming.filter((_, i) => i !== index);
    this.all = this.all.filter((t) => t !== removed);
    this.changed();
  }

  /** How many songs in a row couldn't be played. */
  get brokenCount(): number {
    return this.broken.length;
  }

  /** Takes out the current track because it can't be played. `restoreBroken()` can still bring it back. */
  discardCurrent(): T | null {
    const { current } = this;
    if (current !== null) this.broken.push({ track: current, index: this.all.indexOf(current) });
    this.all = this.all.filter((t) => t !== current);
    this.changed();
    this.current = null;
    return this.next();
  }

  /** Something plays again, so the songs that didn't stay out. */
  forgetBroken() {
    this.broken = [];
  }

  /** Puts the songs that couldn't be played back where they were, and goes back to the first one. */
  restoreBroken() {
    for (const { track, index } of this.broken.reverse()) {
      if (this.current !== null) this.upcoming.unshift(this.current);
      this.current = track;
      const at = Math.max(0, index);
      if (!this.all.includes(track)) this.all = [...this.all.slice(0, at), track, ...this.all.slice(at)];
    }
    this.broken = [];
    this.changed();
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
      // The songs above the one that was picked are still to come. Clearing Up next may have taken them out.
      const loaded = new Set(this.all);
      const above = this.history.slice(0, this.unheard).filter((t) => loaded.has(t));
      this.history = this.history.slice(this.unheard);
      this.passed = new Set([...this.passed].map((i) => i - this.unheard));
      this.unheard = 0;
      this.upcoming = this.arrange([...above, ...this.upcoming]);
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
