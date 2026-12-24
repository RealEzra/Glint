import { LocalQueue, type LocalRepeat } from "@/lib/local/localQueue";
import type { LocalPlayerApi, LocalPlayerState, LocalTrack, PlayOptions } from "@/lib/local/types";

/** Stands in for the real player in the web demo. It keeps time but makes no sound. */
export class DemoPlayer implements LocalPlayerApi {
  private queue = new LocalQueue<LocalTrack>();
  private onChange: (state: LocalPlayerState) => void;
  private playing = false;
  private positionMs = 0;
  private updatedAt = Date.now();
  private volume = 80;

  constructor(onChange: (state: LocalPlayerState) => void) {
    this.onChange = onChange;
    window.setInterval(() => this.tick(), 500);
  }

  state(): LocalPlayerState {
    const { current, upcoming, history, shuffle, repeat, canUndo } = this.queue;
    return {
      current, upcoming, history, shuffle, repeat, canUndo,
      isPlaying: this.playing,
      positionMs: this.positionMs,
      durationMs: current?.durationMs ?? 0,
      volume: this.volume,
      speed: 1,
    };
  }

  // The queue tells entries apart by object, so each one gets its own copy

  play(tracks: LocalTrack[], { startIndex, shuffle }: PlayOptions = {}) {
    if (shuffle !== undefined) this.queue.shuffle = shuffle;
    if (this.queue.load(tracks.map((t) => ({ ...t })), startIndex)) this.restart();
  }

  append(tracks: LocalTrack[]) {
    this.queue.append(tracks.map((t) => ({ ...t })));
    this.emit();
  }

  playNext(tracks: LocalTrack[]) {
    this.queue.playNext(tracks.map((t) => ({ ...t })));
    this.emit();
  }

  stop() {
    this.playing = false;
    this.queue.clear();
  }

  toggle() {
    this.advanceClock();
    this.playing = !this.playing;
    this.emit();
  }

  next() {
    this.skip(false);
  }

  previous() {
    this.advanceClock();
    if (this.positionMs > 4000 || !this.queue.previous()) this.seek(0);
    else this.restart();
  }

  jumpTo(index: number) {
    if (this.queue.jumpTo(index)) this.restart();
  }

  removeAt(index: number) {
    this.queue.removeAt(index);
    this.emit();
  }

  move(from: number, to: number) {
    this.queue.move(from, to);
    this.emit();
  }

  clearUpcoming() {
    this.queue.clearUpcoming();
    this.emit();
  }

  undo() {
    this.queue.undo();
    this.emit();
  }

  upNext(): LocalTrack[] {
    const { current, upcoming } = this.queue;
    return current ? [current, ...upcoming] : [];
  }

  seek(positionMs: number) {
    this.positionMs = positionMs;
    this.updatedAt = Date.now();
    this.emit();
  }

  setVolume(percent: number) {
    this.volume = percent;
  }

  /** The demo makes no sound. */
  setSound() {}

  toggleShuffle() {
    this.queue.setShuffle(!this.queue.shuffle);
    this.emit();
  }

  setRepeat(mode: LocalRepeat) {
    this.queue.repeat = mode;
    this.emit();
  }

  private skip(auto: boolean) {
    if (this.queue.next(auto)) return this.restart();
    this.playing = false;
    this.seek(0);
  }

  private restart() {
    this.playing = true;
    this.seek(0);
  }

  private advanceClock() {
    const now = Date.now();
    if (this.playing) this.positionMs += now - this.updatedAt;
    this.updatedAt = now;
  }

  private tick() {
    if (!this.playing || !this.queue.current) return;
    this.advanceClock();
    if (this.positionMs >= this.queue.current.durationMs) this.skip(true);
    else this.emit();
  }

  private emit() {
    this.advanceClock();
    if (this.queue.current) this.onChange(this.state());
  }
}
