import { create } from "zustand";
import { type Beat, BeatTracker } from "@/lib/audio/beat";
import { usePlayerStore } from "@/store/playerStore";

const tracker = new BeatTracker();

/** The playing song's estimated BPM, once there's a steady beat. */
export const useEstimatedBpm = create<{ bpm: number | null }>(() => ({ bpm: null }));

/** What was heard before the speed changed, as it would be at the normal speed. Until the new beat is clear. */
let known: number | null = null;

function publish() {
  const bpm = tracker.bpm ?? (known && Math.round(known * usePlayerStore.getState().speed));
  if (bpm !== useEstimatedBpm.getState().bpm) useEstimatedBpm.setState({ bpm });
}

/** Takes the levels as they were heard, before sensitivity and the equalizer change them. */
export function hearLevels(bands: number[], at: number) {
  tracker.add(bands, at);
  publish();
}

export function currentBeat(): Beat | null {
  return tracker.beat;
}

export function stopHearing() {
  known = null;
  tracker.reset();
  publish();
}

usePlayerStore.subscribe(({ track, speed }, { track: before, speed: speedBefore }) => {
  if (track?.title !== before?.title || track?.artist !== before?.artist) return stopHearing();
  if (speed === speedBefore) return;
  if (tracker.bpm) known = tracker.bpm / speedBefore;
  tracker.reset();
  publish();
});
