import { Instrument } from "@/lib/studio/instrument";

/** A slow broken chord, in half tones from middle C. */
const NOTES = [60, 67, 72, 76];
const NOTE_MS = 420;
const EVERY_MS = 5000;

let playing: { bells: Instrument; stop: () => void } | null = null;

/** Soft bells for when there's no music to wake up with. `loudness` is from 0 to 1, and null ends them. */
export function chime(loudness: number | null) {
  if (loudness === null) {
    playing?.stop();
    playing = null;
    return;
  }
  if (!playing) {
    const bells = new Instrument();
    const timers = new Set<number>();
    const ring = () => {
      NOTES.forEach((note, i) => {
        const timer = window.setTimeout(() => {
          timers.delete(timer);
          bells.play(note, "bells");
        }, i * NOTE_MS);
        timers.add(timer);
      });
    };
    bells.setVolume(loudness);
    ring();
    const every = window.setInterval(ring, EVERY_MS);
    playing = {
      bells,
      stop: () => {
        window.clearInterval(every);
        timers.forEach((t) => window.clearTimeout(t));
        bells.close();
      },
    };
  }
  playing.bells.setVolume(loudness);
}
