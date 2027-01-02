import { useDemoSound } from "@/lib/demo/demoSound";
import { evenedVolume } from "@/lib/local/replayGain";
import { Deck } from "@/lib/local/deck";
import type { LocalTrack } from "@/lib/local/types";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

export type SnippetState = "loading" | "ready" | "playing" | "failed";

/** Close enough to hear one second as one second. */
const LOOK_MS = 25;

/** Plays short parts of songs beside the main player, so no other part of Glint shows which song it is. */
export class SnippetPlayer {
  private deck: Deck;
  private startSeconds = 0;
  private stopAt = 0;
  private timer = 0;
  private wanted: number | null = null;
  private onChange: (state: SnippetState) => void;
  private state: SnippetState = "loading";

  constructor(onChange: (state: SnippetState) => void) {
    this.onChange = onChange;
    this.deck = new Deck({
      onChange: () => {},
      onEnd: () => this.stop(),
      onFail: () => this.tell("failed"),
    });
    this.deck.audio.addEventListener("canplay", () => {
      if (this.state !== "loading") return;
      this.tell("ready");
      if (this.wanted !== null) this.play(this.wanted);
    });
    // Counts from when it's really heard
    this.deck.audio.addEventListener("playing", () => this.wanted !== null && this.tell("playing"));
  }

  /** `part` is how far into the song the snippet begins, from 0 to 1. */
  open(track: LocalTrack, part: number) {
    const seconds = track.durationMs / 1000;
    this.openAt(track, seconds > 40 ? Math.min(seconds - 20, seconds * part) : 0);
  }

  openAt(track: LocalTrack, seconds: number) {
    this.stop();
    this.tell("loading");
    this.startSeconds = seconds;
    void this.deck.open(track, this.startSeconds);
  }

  play(seconds: number) {
    this.wanted = seconds;
    if (this.state === "loading" || this.state === "failed") return;
    window.clearInterval(this.timer);
    const { volumePercent } = usePlayerStore.getState();
    this.deck.audio.volume = evenedVolume(volumePercent / 100, useAppStore.getState().evenVolume, this.deck.gain);
    this.deck.audio.muted = useDemoSound.getState().sound === "off";
    this.deck.audio.currentTime = this.startSeconds;
    this.stopAt = this.startSeconds + seconds;
    this.deck.play();
    this.timer = window.setInterval(() => {
      if (this.deck.audio.currentTime >= this.stopAt) this.stop();
    }, LOOK_MS);
  }

  stop() {
    window.clearInterval(this.timer);
    this.wanted = null;
    this.deck.pause();
    if (this.state === "playing") this.tell("ready");
  }

  close() {
    this.stop();
    this.deck.close();
  }

  private tell(state: SnippetState) {
    if (state === this.state && state !== "failed") return;
    this.state = state;
    this.onChange(state);
  }
}
