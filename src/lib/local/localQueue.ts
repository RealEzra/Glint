export type LocalRepeat = "off" | "context" | "track";

/** Playback order for local files: what has played, what is playing, and what comes next. */
export class LocalQueue<T> {
  current: T | null = null;
  upcoming: T[] = [];
  history: T[] = [];
  shuffle = false;
  repeat: LocalRepeat = "off";
  /** Every loaded track in its original order. */
  private all: T[] = [];
  private random: () => number;
  /** The order after the last song while repeating, once something looked ahead to it. */
  private nextLap: T[] | null = null;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** Starts a new queue. With `startIndex`, that track plays first and the ones before it count as played. */
  load(tracks: T[], startIndex?: number): T | null {
    this.all = [...tracks];
    this.nextLap = null;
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
    this.all.push(...tracks);
    this.nextLap = null;
    this.upcoming.push(...this.arrange(tracks));
  }

  /** Plays these right after the current track, in the given order even while shuffling. */
  playNext(tracks: T[]) {
    const at = this.current === null ? -1 : this.all.indexOf(this.current);
    this.all.splice(at + 1, 0, ...tracks);
    this.nextLap = null;
    this.upcoming.unshift(...tracks);
  }

  clear() {
    this.load([]);
  }

  /** `auto` means the track ended by itself, which is when "repeat one" applies. */
  next(auto = false): T | null {
    if (auto && this.repeat === "track" && this.current) return this.current;
    if (this.upcoming.length === 0) {
      if (this.repeat !== "context") return null;
      this.upcoming = this.nextLap ?? this.arrange(this.all);
    }
    this.nextLap = null;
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
    this.nextLap = null;
    if (this.current) this.upcoming.unshift(this.current);
    this.current = prev;
    return prev;
  }

  /** Plays an upcoming track, passing over the ones before it. */
  jumpTo(index: number): T | null {
    if (!this.upcoming[index]) return null;
    if (this.current) this.history.push(this.current);
    const passed = this.upcoming.splice(0, index + 1);
    this.current = passed.pop()!;
    this.history.push(...passed);
    return this.current;
  }

  removeAt(index: number) {
    const [removed] = this.upcoming.splice(index, 1);
    if (removed === undefined) return;
    this.all = this.all.filter((t) => t !== removed);
    this.nextLap = null;
  }

  /** Drops the current track for good, e.g. because it cannot be played. */
  discardCurrent(): T | null {
    this.all = this.all.filter((t) => t !== this.current);
    this.nextLap = null;
    this.current = null;
    return this.next();
  }

  move(from: number, to: number) {
    if (!this.upcoming[from] || !this.upcoming[to]) return;
    this.upcoming.splice(to, 0, this.upcoming.splice(from, 1)[0]);
  }

  setShuffle(on: boolean) {
    this.shuffle = on;
    this.nextLap = null;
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
