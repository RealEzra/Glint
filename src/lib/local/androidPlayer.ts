import type { LocalRepeat } from "@/lib/local/localQueue";
import { savedOutputs } from "@/lib/local/savedOutputs";
import { DEFAULT_SOUND, equalizerHeadroom, type SoundSettings } from "@/lib/local/sound";
import { readSnapshot } from "@/lib/local/savedQueue";
import type { LocalPlayerApi, LocalPlayerState, LocalTrack, PlayOptions } from "@/lib/local/types";
import { getAndroidBridge } from "@/lib/runtime";

/** What the Android media service reports. It owns the queue, so music goes on while the page sleeps. */
export interface AndroidPlayback {
  /** Songs are loaded, playing or paused. */
  active: boolean;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  volumePercent: number;
  speed: number;
  shuffle: boolean;
  repeat: LocalRepeat;
  errorId: number;
  error: string;
}

interface QueueEntry {
  uid: string;
  track: LocalTrack;
}

interface QueueWindow {
  current: QueueEntry | null;
  upcoming: QueueEntry[];
  history: QueueEntry[];
  unheard?: number;
  recent?: QueueEntry[];
  canUndo?: boolean;
}

const IDLE: AndroidPlayback = {
  active: false,
  isPlaying: false,
  positionMs: 0,
  durationMs: 0,
  volumePercent: 0,
  speed: 1,
  shuffle: false,
  repeat: "off",
  errorId: 0,
  error: "",
};

export function canPlayOnAndroid(): boolean {
  return Boolean(getAndroidBridge()?.startLocalPlayback);
}

/** Only what the player needs, because a whole library crosses the bridge at once. */
const slim = ({ path, title, artist, album, albumArtist, durationMs, mediaId }: LocalTrack) => ({
  path, title, artist, album, albumArtist, durationMs, mediaId,
});

const forService = (gains: number[] | null) => ({ gains, headroom: gains ? equalizerHeadroom(gains) : 0 });

/** With the equalizer of every known device, so the service can change it while the page sleeps. */
const soundForService = ({ evenVolume, speed, equalizer }: SoundSettings) => ({
  evenVolume, speed, ...forService(equalizer),
  devices: Object.fromEntries(Object.entries(savedOutputs().equalizers).map(([name, { on, gains }]) => [name, forService(on ? gains : null)])),
});

/** Sends commands to the media service and reads its state back. */
export class AndroidPlayer implements LocalPlayerApi {
  private playback = IDLE;
  private sound = DEFAULT_SOUND;
  private queueText = "";
  private queue: QueueWindow = { current: null, upcoming: [], history: [] };

  /** Reads the latest state. Call this before `state()`. */
  sync(): AndroidPlayback {
    const bridge = getAndroidBridge();
    try {
      this.playback = JSON.parse(bridge!.getLocalPlaybackJson!()) as AndroidPlayback;
      const text = bridge!.getLocalQueueJson!();
      if (text !== this.queueText) {
        this.queue = JSON.parse(text) as QueueWindow;
        this.queueText = text;
      }
    } catch {
      this.playback = IDLE;
    }
    return this.playback;
  }

  state(): LocalPlayerState {
    const { isPlaying, positionMs, durationMs, volumePercent, speed, shuffle, repeat } = this.playback;
    const { current, upcoming, history, unheard = 0, recent, canUndo } = this.queue;
    return {
      current: current?.track ?? null,
      upcoming: upcoming.map((e) => e.track),
      history: history.map((e) => e.track),
      unheard,
      recent: (recent ?? history.slice(unheard).reverse()).map((e) => e.track),
      isPlaying,
      positionMs,
      durationMs: durationMs || current?.track.durationMs || 0,
      volume: volumePercent,
      speed,
      shuffle,
      repeat,
      canUndo: canUndo ?? false,
    };
  }

  play(tracks: LocalTrack[], { startIndex, shuffle, undo = true }: PlayOptions = {}) {
    getAndroidBridge()?.startLocalPlayback?.(
      JSON.stringify({ tracks: tracks.map(slim), startIndex: startIndex ?? -1, shuffle: shuffle ?? null, undo, sound: soundForService(this.sound) })
    );
  }

  /** Carries on with the queue the service saved last time. */
  resumeSaved() {
    getAndroidBridge()?.resumeSavedQueue?.(JSON.stringify({ sound: soundForService(this.sound) }));
  }

  append(tracks: LocalTrack[]) {
    getAndroidBridge()?.addLocalTracks?.(JSON.stringify(tracks.map(slim)), false);
  }

  playNext(tracks: LocalTrack[]) {
    getAndroidBridge()?.addLocalTracks?.(JSON.stringify(tracks.map(slim)), true);
  }

  stop() {
    this.send("stop");
  }

  toggle() {
    this.send("toggle");
  }

  next() {
    this.send("next");
  }

  previous() {
    this.send("previous");
  }

  // Entries are named by ID, because the song may have changed since the page last looked

  jumpTo(index: number) {
    this.send("jump", this.queue.upcoming[index]?.uid);
  }

  removeAt(index: number) {
    this.send("remove", this.queue.upcoming[index]?.uid);
  }

  move(from: number, to: number) {
    const { upcoming } = this.queue;
    if (upcoming[from] && upcoming[to]) this.send("move", `${upcoming[from].uid},${upcoming[to].uid}`);
  }

  clearUpcoming() {
    this.send("clear");
  }

  undo() {
    this.send("undo");
  }

  forgetLastQueues() {
    this.send("forgetLastQueues");
  }

  upNext(): LocalTrack[] {
    try {
      const saved = readSnapshot(JSON.parse(getAndroidBridge()!.getSavedQueueJson!()));
      if (saved) return [saved.current, ...saved.upcoming].map((i) => saved.songs[i]);
    } catch {
      // The songs on screen are still right
    }
    const { current, upcoming } = this.state();
    return current ? [current, ...upcoming] : [];
  }

  seek(positionMs: number) {
    this.send("seek", String(Math.max(0, Math.round(positionMs))));
  }

  setVolume(percent: number) {
    getAndroidBridge()?.setVolume(percent);
  }

  setSound(sound: SoundSettings) {
    this.sound = sound;
    this.send("sound", JSON.stringify(soundForService(sound)));
  }

  toggleShuffle() {
    this.send("shuffle", String(!this.playback.shuffle));
  }

  setRepeat(mode: LocalRepeat) {
    // The service answers later, and another press before that is a step from here
    this.playback = { ...this.playback, repeat: mode };
    this.send("repeat", mode);
  }

  private send(action: string, value = "") {
    getAndroidBridge()?.controlLocalPlayback?.(action, value);
  }
}
