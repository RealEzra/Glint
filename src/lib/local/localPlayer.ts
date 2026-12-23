import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { LocalQueue, type LocalRepeat } from "@/lib/local/localQueue";

export interface LocalTrack {
  path: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
}

export interface LocalPlayerState {
  current: LocalTrack | null;
  upcoming: LocalTrack[];
  history: LocalTrack[];
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  volume: number;
  shuffle: boolean;
  repeat: LocalRepeat;
}

interface LocalPlayerCallbacks {
  onChange: (state: LocalPlayerState) => void;
  onError: (message: string) => void;
}

const VOLUME_KEY = "glint_local_volume";
const COVER_SIZE = 384;

const coverCache = new Map<string, Promise<string | null>>();

/** Cover art as a small data URL, so the OBS and LAN pages can show it too. */
export function loadLocalCover(track: LocalTrack): Promise<string | null> {
  const key = track.album ? `${track.artist}|${track.album}` : track.path;
  let cover = coverCache.get(key);
  if (!cover) {
    cover = invoke<string | null>("get_local_cover", { path: track.path })
      .then((url) => (url ? shrinkImage(url) : null))
      .catch(() => null);
    coverCache.set(key, cover);
    if (coverCache.size > 200) coverCache.delete(coverCache.keys().next().value!);
  }
  return cover;
}

function shrinkImage(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, COVER_SIZE / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** Plays local audio files. Lives in the main window only. */
export class LocalPlayer {
  private queue = new LocalQueue<LocalTrack>();
  private audio = new Audio();
  private callbacks: LocalPlayerCallbacks;
  private blobUrl: string | null = null;
  private triedBlob = false;
  private wantsPlay = false;

  constructor(callbacks: LocalPlayerCallbacks) {
    this.callbacks = callbacks;
    const saved = Number(localStorage.getItem(VOLUME_KEY) ?? 80);
    this.audio.volume = Number.isFinite(saved) ? Math.max(0, Math.min(100, saved)) / 100 : 0.8;
    this.audio.preload = "auto";
    for (const event of ["play", "pause", "timeupdate", "seeked", "durationchange", "volumechange"]) {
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
      volume: Math.round(this.audio.volume * 100),
    };
  }

  play(tracks: LocalTrack[]) {
    if (this.queue.load(tracks)) this.playCurrent();
  }

  append(tracks: LocalTrack[]) {
    this.queue.append(tracks);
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

  seek(positionMs: number) {
    this.audio.currentTime = Math.max(0, positionMs / 1000);
    this.emit();
  }

  setVolume(percent: number) {
    this.audio.volume = Math.max(0, Math.min(100, percent)) / 100;
    localStorage.setItem(VOLUME_KEY, String(Math.round(percent)));
  }

  toggleShuffle() {
    this.queue.setShuffle(!this.queue.shuffle);
    this.emit();
  }

  setRepeat(mode: LocalRepeat) {
    this.queue.repeat = mode;
    this.emit();
  }

  private emit() {
    if (this.queue.current) this.callbacks.onChange(this.state());
  }

  private advance(auto: boolean) {
    if (this.queue.next(auto)) {
      this.playCurrent();
      return;
    }
    // End of the queue: stay on the last track, paused at the start
    this.wantsPlay = false;
    this.audio.pause();
    this.seek(0);
  }

  private playCurrent() {
    const track = this.queue.current;
    if (!track) return;
    this.releaseBlob();
    this.triedBlob = false;
    this.wantsPlay = true;
    this.audio.src = convertFileSrc(track.path);
    this.startAudio();
    this.publishMetadata(track);
    this.emit();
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
    if (this.queue.discardCurrent()) this.playCurrent();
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
