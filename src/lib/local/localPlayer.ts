import { loadLocalCover } from "@/lib/local/covers";
import { Deck } from "@/lib/local/deck";
import { LocalQueue, type LocalRepeat } from "@/lib/local/localQueue";
import { Equalizer } from "@/lib/local/equalizer";
import { evenedVolume } from "@/lib/local/replayGain";
import { DEFAULT_SOUND, type SoundSettings } from "@/lib/local/sound";
import { crossfadeSeconds, crossfadeVolumes } from "@/lib/local/transitions";
import { forgetQueue, QueueSaver, type SavedQueue } from "@/lib/local/savedQueue";
import type { LocalPlayerApi, LocalPlayerState, LocalTrack, PlayOptions } from "@/lib/local/types";

interface LocalPlayerCallbacks {
  onChange: (state: LocalPlayerState) => void;
  onError: (message: string) => void;
}

/** Other webviews can lose the sound of files streamed by the asset protocol once it goes through the equalizer. */
const EQUALIZER_CAN_STREAM = navigator.userAgent.includes("Windows");

/** The next song is opened this long before it's needed. */
const OPEN_EARLY_MS = 15_000;
/** Without a crossfade, the last song gets this long to play its very end. */
const FINISH_MS = 250;
const FADE_STEP_MS = 40;

const VOLUME_KEY = "glint_local_volume";

/** Plays local audio files on desktop. Lives in the main window only. */
export class LocalPlayer implements LocalPlayerApi {
  private queue = new LocalQueue<LocalTrack>();
  /** The song that plays. */
  private deck: Deck;
  /** Holds the next song, or the last one while it fades out. */
  private spare: Deck;
  private saver = new QueueSaver(this.queue);
  private callbacks: LocalPlayerCallbacks;
  private wantsPlay = false;
  /** What the listener picked, from 0 to 1. The audio elements' own volume also has ReplayGain in it. */
  private volume: number;
  private sound = DEFAULT_SOUND;
  /** Only made once it's turned on. */
  private equalizer: Equalizer | null = null;
  /** Starts the next song on time. */
  private startTimer: number | undefined;
  private fadeTimer: number | undefined;

  constructor(callbacks: LocalPlayerCallbacks) {
    this.callbacks = callbacks;
    const saved = Number(localStorage.getItem(VOLUME_KEY) ?? 80);
    this.volume = Number.isFinite(saved) ? Math.max(0, Math.min(100, saved)) / 100 : 0.8;
    const makeDeck = () => new Deck({
      onChange: (deck) => {
        this.applyVolume();
        if (deck !== this.deck) return;
        this.watchEnd();
        this.emit();
      },
      onEnd: (deck) => deck === this.deck && this.advance(true),
      onFail: (deck) => deck === this.deck && this.skipBroken(),
    });
    this.deck = makeDeck();
    this.spare = makeDeck();
    this.registerMediaKeys();
  }

  state(): LocalPlayerState {
    const { current, upcoming, history, shuffle, repeat, canUndo } = this.queue;
    return {
      current,
      upcoming,
      history,
      shuffle,
      repeat,
      canUndo,
      isPlaying: Boolean(current) && this.wantsPlay,
      positionMs: Math.floor(this.deck.positionMs),
      durationMs: this.deck.durationMs,
      volume: Math.round(this.volume * 100),
      speed: this.sound.speed,
    };
  }

  // The queue tells entries apart by object, so each one gets its own copy

  play(tracks: LocalTrack[], { startIndex, shuffle }: PlayOptions = {}) {
    if (shuffle !== undefined) this.queue.shuffle = shuffle;
    if (this.queue.load(tracks.map((t) => ({ ...t })), startIndex)) this.playCurrent();
  }

  /** Carries on with a queue from last time. */
  restore(saved: SavedQueue, positionMs: number) {
    if (this.queue.restore({ ...saved, songs: saved.songs.map((t) => ({ ...t })) })) this.playCurrent(positionMs);
  }

  append(tracks: LocalTrack[]) {
    this.queue.append(tracks.map((t) => ({ ...t })));
    this.emit();
  }

  playNext(tracks: LocalTrack[]) {
    this.queue.playNext(tracks.map((t) => ({ ...t })));
    this.emit();
  }

  /** Stops playback and forgets the queue. */
  stop() {
    this.wantsPlay = false;
    this.saver.flush();
    this.queue.clear();
    this.settle();
    this.deck.close();
    this.spare.close();
    this.equalizer?.rest();
    if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
  }

  toggle() {
    this.wantsPlay = !this.wantsPlay;
    if (this.wantsPlay) this.startAudio();
    else this.pauseAudio();
    this.emit();
  }

  next() {
    this.advance(false);
  }

  previous() {
    if (this.deck.positionMs > 4000 || !this.queue.previous()) this.seek(0);
    else this.playCurrent();
  }

  jumpTo(index: number) {
    if (this.queue.jumpTo(index)) this.playCurrent();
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
    this.settle();
    this.deck.audio.currentTime = Math.max(0, positionMs / 1000);
    this.emit();
  }

  setVolume(percent: number) {
    this.volume = Math.max(0, Math.min(100, percent)) / 100;
    localStorage.setItem(VOLUME_KEY, String(Math.round(percent)));
    this.applyVolume();
    this.emit();
  }

  setSound(sound: SoundSettings) {
    this.sound = sound;
    this.applyVolume();
    for (const { audio } of [this.deck, this.spare]) {
      // A new song starts at the default speed
      audio.defaultPlaybackRate = sound.speed;
      audio.playbackRate = sound.speed;
    }
    if (sound.equalizer && !this.equalizer) this.addEqualizer();
    this.equalizer?.set(sound.equalizer);
    this.watchEnd();
    this.emit();
  }

  private addEqualizer() {
    this.settle();
    this.spare.close();
    try {
      this.equalizer = new Equalizer();
      for (const deck of [this.deck, this.spare]) {
        // Without this, the webview silences files from the asset protocol
        deck.audio.crossOrigin = "anonymous";
        deck.readsWhole = !EQUALIZER_CAN_STREAM;
        this.equalizer.add(deck.audio);
      }
    } catch (e) {
      console.warn("Couldn't start the equalizer:", e);
      return;
    }
    // The song has to be opened again to allow it
    this.deck.reopen();
    if (this.wantsPlay) this.equalizer.resume();
  }

  toggleShuffle() {
    this.queue.setShuffle(!this.queue.shuffle);
    this.emit();
  }

  setRepeat(mode: LocalRepeat) {
    this.queue.repeat = mode;
    this.emit();
  }

  private applyVolume() {
    for (const { audio, gain, fade } of [this.deck, this.spare]) {
      audio.volume = evenedVolume(this.volume, this.sound.evenVolume, gain) * fade;
    }
  }

  private emit() {
    if (!this.queue.current) return;
    const state = this.state();
    this.saver.note(state.positionMs, state.isPlaying);
    this.callbacks.onChange(state);
  }

  private advance(auto: boolean) {
    if (this.queue.next(auto)) {
      this.playCurrent();
      return;
    }
    // End of the queue: stay on the last track, paused at the start
    this.wantsPlay = false;
    this.pauseAudio();
    this.seek(0);
  }

  private playCurrent(positionMs = 0) {
    const track = this.queue.current;
    if (!track) return;
    this.settle();
    this.wantsPlay = true;
    // Silence the previous song while the new file is being opened
    this.deck.pause();
    if (this.spare.track === track && this.spare.ready) {
      this.swapDecks();
      this.spare.close();
    } else {
      void this.deck.open(track, positionMs / 1000);
    }
    this.startAudio();
    this.publishMetadata(track);
    this.emit();
  }

  private swapDecks() {
    [this.deck, this.spare] = [this.spare, this.deck];
    this.applyVolume();
  }

  private pauseAudio() {
    this.settle();
    this.deck.pause();
    this.equalizer?.rest();
  }

  private startAudio() {
    this.equalizer?.resume();
    this.deck.play();
  }

  // ---- From one song to the next ----

  /** Opens the next song near the end of this one, and starts it on time. */
  private watchEnd() {
    window.clearTimeout(this.startTimer);
    const { track } = this.deck;
    if (!this.wantsPlay || !track || track !== this.queue.current || this.fadeTimer !== undefined) return;
    const leftMs = (this.deck.durationMs - this.deck.positionMs) / this.sound.speed;
    if (leftMs > this.sound.crossfade * 1000 + OPEN_EARLY_MS) return;

    const next = this.queue.peekNext(true);
    if (this.spare.track !== next) {
      // The queue may have changed since the last look
      if (next) void this.spare.open(next);
      else this.spare.close();
    }
    if (!next || !this.spare.ready) return;
    const fade = crossfadeSeconds(
      this.sound.crossfade,
      { track, seconds: this.deck.durationMs / 1000 / this.sound.speed },
      { track: next, seconds: this.spare.durationMs / 1000 / this.sound.speed }
    );
    const waitMs = leftMs - fade * 1000;
    // The position comes in a few times a second, so there's a closer look before the end
    if (waitMs < 400) this.startTimer = window.setTimeout(() => this.blend(next, fade), Math.max(0, waitMs));
  }

  /** Moves on while the last song still plays its end. */
  private blend(next: LocalTrack, fadeSeconds: number) {
    if (!this.wantsPlay || this.queue.peekNext(true) !== next || this.spare.track !== next || !this.spare.ready) return;
    this.queue.next(true);
    this.spare.fade = fadeSeconds > 0 ? 0 : 1;
    this.swapDecks();
    this.startAudio();
    this.publishMetadata(next);

    const startedAt = performance.now();
    const lengthMs = fadeSeconds > 0 ? fadeSeconds * 1000 : FINISH_MS;
    this.fadeTimer = window.setInterval(() => {
      const part = (performance.now() - startedAt) / lengthMs;
      if (part >= 1) return this.settle();
      if (fadeSeconds <= 0) return;
      const { ending, starting } = crossfadeVolumes(part);
      this.spare.fade = ending;
      this.deck.fade = starting;
      this.applyVolume();
    }, FADE_STEP_MS);
    this.emit();
  }

  /** Ends a blend right away, leaving only the song that plays. */
  private settle() {
    window.clearTimeout(this.startTimer);
    if (this.fadeTimer === undefined) return;
    window.clearInterval(this.fadeTimer);
    this.fadeTimer = undefined;
    this.spare.close();
    this.deck.fade = 1;
    this.applyVolume();
  }

  private skipBroken() {
    const track = this.queue.current;
    if (!track) return;
    this.callbacks.onError(`Can't play “${track.title}”. The file is missing or its format isn't supported.`);
    if (this.queue.discardCurrent()) this.playCurrent();
    else {
      this.stop();
      forgetQueue();
      this.callbacks.onChange(this.state());
    }
  }

  private publishMetadata(track: LocalTrack) {
    if (!("mediaSession" in navigator)) return;
    const { title, artist, album } = track;
    navigator.mediaSession.metadata = new MediaMetadata({ title, artist, album });
    void loadLocalCover(track).then((src) => {
      if (!src || this.queue.current !== track) return;
      navigator.mediaSession.metadata = new MediaMetadata({ title, artist, album, artwork: [{ src }] });
    });
  }

  private registerMediaKeys() {
    if (!("mediaSession" in navigator)) return;
    const on = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // action not supported by this webview
      }
    };
    on("play", () => !this.wantsPlay && this.toggle());
    on("pause", () => this.wantsPlay && this.toggle());
    on("nexttrack", () => this.next());
    on("previoustrack", () => this.previous());
    on("seekto", (d) => d.seekTime !== undefined && this.seek(d.seekTime * 1000));
  }
}
