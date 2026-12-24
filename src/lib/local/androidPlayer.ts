import type { LocalRepeat } from "@/lib/local/localQueue";
import type { EvenVolume } from "@/lib/local/replayGain";
import type { LocalPlayerApi, LocalPlayerState, LocalTrack, PlayOptions } from "@/lib/local/types";
import { getAndroidBridge } from "@/lib/runtime";

/** What the Android media service reports. It owns the queue, so music goes on while the page sleeps. */
export interface AndroidPlayback {
  /** Songs are loaded, playing or paused. */
  active: boolean;
  isPlaying: boolean;
  /** Paused because another app started playing. */
  yielded: boolean;
  positionMs: number;
  durationMs: number;
  volumePercent: number;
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
}

const IDLE: AndroidPlayback = {
  active: false,
  isPlaying: false,
  yielded: false,
  positionMs: 0,
  durationMs: 0,
  volumePercent: 0,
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

/** Sends commands to the media service and reads its state back. */
export class AndroidPlayer implements LocalPlayerApi {
  private playback = IDLE;
  private evenVolume: EvenVolume = "off";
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
    const { isPlaying, positionMs, durationMs, volumePercent, shuffle, repeat } = this.playback;
    const { current, upcoming, history } = this.queue;
    return {
      current: current?.track ?? null,
      upcoming: upcoming.map((e) => e.track),
      history: history.map((e) => e.track),
      isPlaying,
      positionMs,
      durationMs: durationMs || current?.track.durationMs || 0,
      volume: volumePercent,
      shuffle,
      repeat,
    };
  }

  play(tracks: LocalTrack[], { startIndex, shuffle }: PlayOptions = {}) {
    getAndroidBridge()?.startLocalPlayback?.(
      JSON.stringify({ tracks: tracks.map(slim), startIndex: startIndex ?? -1, shuffle: shuffle ?? null, evenVolume: this.evenVolume })
    );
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

  seek(positionMs: number) {
    this.send("seek", String(Math.max(0, Math.round(positionMs))));
  }

  setVolume(percent: number) {
    getAndroidBridge()?.setVolume(percent);
  }

  setEvenVolume(mode: EvenVolume) {
    this.evenVolume = mode;
    this.send("evenVolume", mode);
  }

  toggleShuffle() {
    this.send("shuffle", String(!this.playback.shuffle));
  }

  setRepeat(mode: LocalRepeat) {
    this.send("repeat", mode);
  }

  private send(action: string, value = "") {
    getAndroidBridge()?.controlLocalPlayback?.(action, value);
  }
}
