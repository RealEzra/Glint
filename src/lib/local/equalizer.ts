import { EQUALIZER_BANDS, EQUALIZER_Q, equalizerHeadroom, FLAT } from "@/lib/local/sound";

/** Long enough that moving a slider doesn't click. */
const EASE_SECONDS = 0.02;

/** Sends an audio element's sound through the equalizer. The element can't leave it again, so "off" is flat. */
export class Equalizer {
  private context = new AudioContext({ latencyHint: "playback" });
  private preamp = this.context.createGain();
  private bands = EQUALIZER_BANDS.map(
    (frequency) => new BiquadFilterNode(this.context, { type: "peaking", frequency, Q: EQUALIZER_Q, gain: 0 })
  );

  constructor(audio: HTMLAudioElement) {
    let last: AudioNode = this.context.createMediaElementSource(audio);
    for (const node of [this.preamp, ...this.bands, this.context.destination]) last = last.connect(node);
  }

  set(gains: number[] | null) {
    const now = this.context.currentTime;
    const shown = gains ?? FLAT;
    this.preamp.gain.setTargetAtTime(10 ** (-equalizerHeadroom(shown) / 20), now, EASE_SECONDS);
    this.bands.forEach((band, i) => band.gain.setTargetAtTime(shown[i], now, EASE_SECONDS));
  }

  resume() {
    void this.context.resume().catch(() => {});
  }

  /** Lets go of the speakers while nothing plays. */
  rest() {
    void this.context.suspend().catch(() => {});
  }
}
