import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { loadLocalCover } from "@/lib/local/covers";
import { LocalQueue, type LocalRepeat } from "@/lib/local/localQueue";
import { evenedVolume, type EvenVolume, type ReplayGain } from "@/lib/local/replayGain";
import type { LocalPlayerApi, LocalPlayerState, LocalTrack, PlayOptions } from "@/lib/local/types";

interface LocalPlayerCallbacks {
  onChange: (state: LocalPlayerState) => void;
  onError: (message: string) => void;
}

const VOLUME_KEY = "glint_local_volume";

/** Plays local audio files on desktop. Lives in the main window only. */
export class LocalPlayer implements LocalPlayerApi {
  private queue = new LocalQueue<LocalTrack>();
  private audio = new Audio();
  private callbacks: LocalPlayerCallbacks;
  private blobUrl: string | null = null;
  private triedBlob = false;
  private wantsPlay = false;
  /** What the listener picked, from 0 to 1. The audio element's own volume also has ReplayGain in it. */
  private volume: number;
  private evenVolume: EvenVolume = "off";
  private gain: ReplayGain | null = null;

  constructor(callbacks: LocalPlayerCallbacks) {
    this.callbacks = callbacks;
    const saved = Number(localStorage.getItem(VOLUME_KEY) ?? 80);
    this.volume = Number.isFinite(saved) ? Math.max(0, Math.min(100, saved)) / 100 : 0.8;
    this.applyVolume();
    this.audio.preload = "auto";
    for (const event of ["play", "pause", "timeupdate", "seeked", "durationchange"]) {
      this.audio.addEventListener(event, () => this.emit());
    }
    this.audio.addEventListener("ended", () => this.advance(true));
    this.audio.addEventListener("error", () => void this.handleError());
    this.registerMediaKeys();
  }

  state(): LocalPlayerState {
    const { current, upcoming, history, shuffle, repeat } = this.queue;
    const duration = this.audio.duration;
    return {
      current,
      upcoming,
      history,
      shuffle,
      repeat,
      isPlaying: Boolean(current) && this.wantsPlay,
      positionMs: Math.floor(this.audio.currentTime * 1000),
      durationMs: Number.isFinite(duration) && duration > 0 ? duration * 1000 : current?.durationMs ?? 0,
      volume: Math.round(this.volume * 100),
    };
  }

  // The queue tells entries apart by object, so each one gets its own copy

  play(tracks: LocalTrack[], { startIndex, shuffle }: PlayOptions = {}) {
    if (shuffle !== undefined) this.queue.shuffle = shuffle;
    if (this.queue.load(tracks.map((t) => ({ ...t })), startIndex)) void this.playCurrent();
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
    this.queue.clear();
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    this.releaseBlob();
    if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
  }

  toggle() {
    this.wantsPlay = !this.wantsPlay;
    if (this.wantsPlay) this.startAudio();
    else this.audio.pause();
    this.emit();
  }

  next() {
    this.advance(false);
  }

  previous() {
    if (this.audio.currentTime > 4 || !this.queue.previous()) this.seek(0);
    else void this.playCurrent();
  }

  jumpTo(index: number) {
    if (this.queue.jumpTo(index)) void this.playCurrent();
  }

  removeAt(index: number) {
    this.queue.removeAt(index);
    this.emit();
  }

  move(from: number, to: number) {
    this.queue.move(from, to);
    this.emit();
  }

  seek(positionMs: number) {
    this.audio.currentTime = Math.max(0, positionMs / 1000);
    this.emit();
  }

  setVolume(percent: number) {
    this.volume = Math.max(0, Math.min(100, percent)) / 100;
    localStorage.setItem(VOLUME_KEY, String(Math.round(percent)));
    this.applyVolume();
    this.emit();
  }

  setEvenVolume(mode: EvenVolume) {
    this.evenVolume = mode;
    this.applyVolume();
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
    this.audio.volume = evenedVolume(this.volume, this.evenVolume, this.gain);
  }

  private emit() {
    if (this.queue.current) this.callbacks.onChange(this.state());
  }

  private advance(auto: boolean) {
    if (this.queue.next(auto)) {
      void this.playCurrent();
      return;
    }
    // End of the queue: stay on the last track, paused at the start
    this.wantsPlay = false;
    this.audio.pause();
    this.seek(0);
  }

  private async playCurrent() {
    const track = this.queue.current;
    if (!track) return;
    this.releaseBlob();
    this.triedBlob = false;
    this.wantsPlay = true;
    // Silence the previous song while the new file is being opened
    this.audio.pause();
    this.publishMetadata(track);
    this.emit();
    let gain: ReplayGain | null = null;
    try {
      gain = await invoke<ReplayGain | null>("prepare_local_track", { path: track.path });
    } catch {
      // The load error below reports it
    }
    if (this.queue.current !== track) return;
    this.gain = gain;
    this.applyVolume();
    this.audio.src = convertFileSrc(track.path);
    if (this.wantsPlay) this.startAudio();
  }

  private startAudio() {
    // Load failures arrive through the "error" event
    this.audio.play().catch(() => {});
  }

  private async handleError() {
    const track = this.queue.current;
    if (!track || !this.audio.hasAttribute("src")) return;

    // Linux webviews can refuse to stream from the asset protocol but still play a blob
    if (!this.triedBlob) {
      this.triedBlob = true;
      try {
        const res = await fetch(convertFileSrc(track.path));
        if (this.queue.current !== track) return;
        if (res.ok) {
          const blob = await res.blob();
          if (this.queue.current !== track) return;
          this.blobUrl = URL.createObjectURL(blob);
          this.audio.src = this.blobUrl;
          if (this.wantsPlay) this.startAudio();
          return;
        }
      } catch {
        // fall through to skipping the file
      }
      if (this.queue.current !== track) return;
    }

    this.callbacks.onError(`Can't play “${track.title}”. The file is missing or its format isn't supported.`);
    if (this.queue.discardCurrent()) void this.playCurrent();
    else {
      this.stop();
      this.callbacks.onChange(this.state());
    }
  }

  private releaseBlob() {
    if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
    this.blobUrl = null;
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
