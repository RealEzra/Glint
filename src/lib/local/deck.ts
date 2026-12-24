import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { ReplayGain } from "@/lib/local/replayGain";
import type { LocalTrack } from "@/lib/local/types";

interface DeckEvents {
  onChange: (deck: Deck) => void;
  onEnd: (deck: Deck) => void;
  /** The song can't be played. */
  onFail: (deck: Deck) => void;
}

/** Plays one file. The player has two, so the next song can be ready before this one ends. */
export class Deck {
  readonly audio = new Audio();
  track: LocalTrack | null = null;
  gain: ReplayGain | null = null;
  /** Part of the volume while songs blend, from 0 to 1. */
  fade = 1;
  failed = false;
  /** Reads whole files first, for webviews that can't stream them. */
  readsWhole = false;
  private events: DeckEvents;
  private opened = false;
  private wantsPlay = false;
  private triedWhole = false;
  private blobUrl: string | null = null;
  /** Goes up with each new song, so slow answers for an earlier one are ignored. */
  private turn = 0;

  constructor(events: DeckEvents) {
    this.events = events;
    this.audio.preload = "auto";
    for (const event of ["play", "pause", "timeupdate", "seeked", "durationchange"]) {
      this.audio.addEventListener(event, () => this.opened && events.onChange(this));
    }
    this.audio.addEventListener("ended", () => this.opened && events.onEnd(this));
    this.audio.addEventListener("error", () => this.opened && void this.handleError());
  }

  get positionMs(): number {
    return this.opened ? this.audio.currentTime * 1000 : 0;
  }

  get durationMs(): number {
    const { duration } = this.audio;
    return this.opened && Number.isFinite(duration) && duration > 0 ? duration * 1000 : this.track?.durationMs ?? 0;
  }

  /** Enough has loaded to start without a pause. */
  get ready(): boolean {
    return this.opened && !this.failed && this.audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;
  }

  /** Opens a song. It only plays after `play()`. */
  async open(track: LocalTrack, atSeconds = 0) {
    this.close();
    this.track = track;
    const turn = this.turn;
    let gain: ReplayGain | null = null;
    try {
      gain = await invoke<ReplayGain | null>("prepare_local_track", { path: track.path });
    } catch {
      // The load error reports it
    }
    if (turn !== this.turn) return;
    this.gain = gain;
    if (!this.readsWhole) this.start(convertFileSrc(track.path), atSeconds);
    else if (!(await this.openWhole(atSeconds))) this.fail();
  }

  /** Opens the same song again at the same place, after something about the audio element changed. */
  reopen() {
    if (!this.track) return;
    const { wantsPlay } = this;
    void this.open(this.track, this.positionMs / 1000);
    this.wantsPlay = wantsPlay;
  }

  play() {
    this.wantsPlay = true;
    // Load failures arrive through the "error" event
    if (this.opened) this.audio.play().catch(() => {});
  }

  pause() {
    this.wantsPlay = false;
    this.audio.pause();
  }

  /** Stops and lets go of the file. */
  close() {
    this.turn++;
    this.pause();
    if (this.opened) {
      this.opened = false;
      this.audio.removeAttribute("src");
      this.audio.load();
    }
    this.releaseBlob();
    this.track = null;
    this.gain = null;
    this.fade = 1;
    this.failed = false;
    this.triedWhole = false;
  }

  private start(src: string, atSeconds: number) {
    this.audio.src = src;
    this.opened = true;
    if (atSeconds > 0) this.audio.currentTime = atSeconds;
    this.events.onChange(this);
    if (this.wantsPlay) this.play();
  }

  private async handleError() {
    const turn = this.turn;
    // Linux webviews can refuse to stream from the asset protocol but still play a blob
    if (!this.triedWhole && (await this.openWhole(0))) return;
    if (turn === this.turn) this.fail();
  }

  /** False when the file can't be read. */
  private async openWhole(atSeconds: number): Promise<boolean> {
    const { track, turn } = this;
    if (!track) return true;
    this.triedWhole = true;
    try {
      const res = await fetch(convertFileSrc(track.path));
      const blob = res.ok ? await res.blob() : null;
      if (turn !== this.turn) return true;
      if (!blob) return false;
      this.releaseBlob();
      this.blobUrl = URL.createObjectURL(blob);
      this.start(this.blobUrl, atSeconds);
      return true;
    } catch {
      return turn !== this.turn;
    }
  }

  private fail() {
    this.failed = true;
    this.events.onFail(this);
  }

  private releaseBlob() {
    if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
    this.blobUrl = null;
  }
}
