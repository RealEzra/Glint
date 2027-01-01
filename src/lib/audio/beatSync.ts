import { create } from "zustand";
import { type Beat, BeatTracker } from "@/lib/audio/beat";
import { usePlayerStore } from "@/store/playerStore";

const tracker = new BeatTracker();

/** The playing song's estimated BPM, once there's a steady beat. */
export const useEstimatedBpm = create<{ bpm: number | null }>(() => ({ bpm: null }));

function publish() {
  const { bpm } = tracker;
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
  tracker.reset();
  publish();
}

usePlayerStore.subscribe(({ track, speed }, { track: before, speed: speedBefore }) => {
  if (track?.title !== before?.title || track?.artist !== before?.artist || speed !== speedBefore) stopHearing();
});
