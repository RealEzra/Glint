import { subscribeAudioFrame } from "@/lib/audio/systemAudioVisualizer";
import { beatPhase } from "@/lib/audio/beat";
import { currentBeat } from "@/lib/audio/beatSync";
import { type Pulse, PulseTracker } from "@/lib/audio/pulseTracker";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

const tracker = new PulseTracker();
const listeners = new Set<(pulse: Pulse) => void>();
let stop: (() => void) | null = null;

/** Calls back about 30 times a second while Glint hears the music. */
export function subscribePulse(fn: (pulse: Pulse) => void): () => void {
  listeners.add(fn);
  stop ??= start();
  return () => {
    listeners.delete(fn);
    if (listeners.size) return;
    stop?.();
    stop = null;
  };
}

function start(): () => void {
  const offFrame = subscribeAudioFrame((frame) => {
    const now = performance.now();
    const beat = useAppStore.getState().beatSync ? currentBeat() : null;
    const pulse = tracker.add(frame, now, beat && beatPhase(beat, now));
    for (const fn of listeners) fn(pulse);
  });
  const offSong = usePlayerStore.subscribe(({ track }, { track: before }) => {
    if (track?.title !== before?.title || track?.artist !== before?.artist) tracker.reset();
  });
  return () => {
    offFrame();
    offSong();
  };
}
