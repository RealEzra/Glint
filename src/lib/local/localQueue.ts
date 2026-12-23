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

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  load(tracks: T[]): T | null {
    this.all = [...tracks];
    this.history = [];
    this.upcoming = this.arrange(tracks);
    this.current = this.upcoming.shift() ?? null;
    return this.current;
  }

  append(tracks: T[]) {
    this.all.push(...tracks);
    this.upcoming.push(...this.arrange(tracks));
  }

  clear() {
    this.load([]);
  }

  /** `auto` means the track ended by itself, which is when "repeat one" applies. */
  next(auto = false): T | null {
    if (auto && this.repeat === "track" && this.current) return this.current;
    if (this.upcoming.length === 0) {
      if (this.repeat !== "context") return null;
      this.upcoming = this.arrange(this.all);
    }
    if (this.current) this.history.push(this.current);
    this.current = this.upcoming.shift() ?? null;
    return this.current;
  }

  previous(): T | null {
    const prev = this.history.pop();
    if (!prev) return null;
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
    if (removed !== undefined) this.all = this.all.filter((t) => t !== removed);
  }

  /** Drops the current track for good, e.g. because it cannot be played. */
  discardCurrent(): T | null {
    this.all = this.all.filter((t) => t !== this.current);
    this.current = null;
    return this.next();
  }

  move(from: number, to: number) {
    if (!this.upcoming[from] || !this.upcoming[to]) return;
    this.upcoming.splice(to, 0, this.upcoming.splice(from, 1)[0]);
  }

  setShuffle(on: boolean) {
    this.shuffle = on;
    if (on) {
      this.upcoming = this.arrange(this.upcoming);
    } else {
      const position = new Map(this.all.map((t, i) => [t, i]));
      this.upcoming.sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0));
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
