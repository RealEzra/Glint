import { page } from "@/dev/sims/show";
import { ensureSong } from "@/dev/sims/song";
import type { Sim } from "@/dev/sims/types";
import { type MadeUpSound, pretendSound, useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { beginSimulation } from "@/lib/dev/simulating";

const BANDS = 16;

/** A kick on every beat and a hi-hat between them, as 16 levels from low to high. */
export function steadyBeat(bpm: number): (now: number) => number[] {
  return (now) => {
    const beat = ((now / 60_000) * bpm) % 1;
    const kick = Math.exp(-beat * 9);
    const hat = Math.exp(-((beat + 0.5) % 1) * 16);
    return Array.from({ length: BANDS }, (_, i) => {
      const high = i / (BANDS - 1);
      return Math.min(1, 0.12 + kick * 0.85 * (1 - high) ** 2 + hat * 0.35 * high ** 2);
    });
  };
}

function hear(name: string, sound: MadeUpSound) {
  const was = useAudioVisualizerStore.getState().active;
  beginSimulation({
    id: "sound", name, music: true,
    stop: () => {
      pretendSound(null);
      const { start, stop } = useAudioVisualizerStore.getState();
      if (was) void start();
      else stop();
    },
  });
  pretendSound(sound);
  void useAudioVisualizerStore.getState().start();
  // Its meters show what Glint hears, and why it hears nothing
  page({ type: "studio" });
}

const group = "Sound" as const;
export const SOUND_SIMS: Sim[] = [
  {
    id: "beat", group, name: "Steady beat", about: "Glint hears it, but you don't. It needs a few seconds to find the tempo.", input: { type: "number", value: "120", label: "Beats per minute" },
    run: (typed) => {
      const bpm = Number(typed);
      if (!(bpm >= 40 && bpm <= 240)) throw new Error("Choose a tempo from 40 to 240.");
      ensureSong();
      hear(`${bpm} BPM`, { levels: steadyBeat(bpm) });
    },
  },
  { id: "loud", group, name: "As loud as it gets", run: () => { ensureSong(); hear("Loud", { levels: () => new Array<number>(BANDS).fill(1) }); } },
  { id: "silence", group, name: "Silence", about: "The music plays, but no sound arrives.", run: () => { ensureSong(); hear("Silence", { levels: () => new Array<number>(BANDS).fill(0) }); } },
  {
    id: "no-permission", group, name: "No permission to listen",
    run: () => hear("No permission", { problem: "Glint isn't allowed to hear what plays. Allow it in your system's privacy settings, then try again." }),
  },
];
