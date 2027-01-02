import { useRef, useState } from "react";
import { useFrames } from "@/components/studio/Screen";
import { beatPhase } from "@/lib/audio/beat";
import { currentBeat, useEstimatedBpm } from "@/lib/audio/beatSync";
import { setListening, useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { useReducedMotion } from "@/lib/motion";
import { addTap, tapTempo } from "@/lib/studio/dsp";
import { usePlayerStore } from "@/store/playerStore";

const SWING = 26;

export function TempoTool() {
  const heard = useEstimatedBpm((s) => s.bpm);
  const listening = useAudioVisualizerStore((s) => s.active);
  const inFile = usePlayerStore((s) => (s.track ? s.localPlaying()?.bpm ?? null : null));
  const speed = usePlayerStore((s) => s.speed);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const calm = useReducedMotion();
  const [taps, setTaps] = useState<number[]>([]);
  // Another song has another tempo
  const song = usePlayerStore((s) => s.track?.id);
  const [tappedFor, setTappedFor] = useState(song);
  if (song !== tappedFor) {
    setTappedFor(song);
    setTaps([]);
  }
  const tapped = tapTempo(taps);
  const bpm = tapped ?? heard ?? (inFile && inFile * speed);
  const from = tapped ? "From your taps" : heard ? "Heard in the music" : inFile ? "From the song's file" : taps.length ? "Keep tapping…" : listening ? "Listening for a beat" : "Tap along with the music";

  const arm = useRef<SVGGElement>(null);
  const light = useRef<HTMLElement>(null);
  /** Counts beats, a little behind the real one so corrections don't make the arm jump. */
  const beats = useRef(0);

  useFrames(light, (now, seconds) => {
    const goes = bpm !== null && (tapped !== null || isPlaying);
    if (goes) {
      beats.current += (seconds * bpm) / 60;
      const beat = tapped ? { bpm: tapped, beatAt: taps[taps.length - 1] } : heard ? currentBeat() : null;
      if (beat) {
        const off = ((beatPhase(beat, now) - beats.current) % 1 + 1.5) % 1 - 0.5;
        beats.current += off * Math.min(1, seconds * 8);
      }
    }
    const phase = beats.current - Math.floor(beats.current);
    light.current!.style.opacity = goes ? String(Math.exp(-phase * 5).toFixed(3)) : "0";
    // It ticks in the middle, like a real one
    arm.current!.style.transform = `rotate(${goes && !calm ? (Math.sin(beats.current * Math.PI) * SWING).toFixed(2) : 0}deg)`;
    return goes;
  });

  const tap = () => {
    const now = performance.now();
    setTaps((all) => addTap(all, now));
  };

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="studio-screen flex min-h-36 flex-1 items-stretch gap-2 p-3">
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <p className="studio-readout"><b>{bpm ? Math.round(bpm) : "–"}</b> BPM</p>
          <div>
            <p role="status" className="studio-screen-note">{from}</p>
            {bpm && <p className="studio-screen-note">{Math.round(60_000 / bpm)} ms per beat</p>}
          </div>
        </div>
        <svg viewBox="0 0 90 110" aria-hidden className="studio-metronome">
          <path className="studio-metronome-body" d="M33 6h24l20 98H13z" />
          <path className="studio-metronome-scale" d="M45 22v64M40 30h10M42 40h6M40 50h10M42 60h6M40 70h10" />
          <g ref={arm} className="studio-metronome-arm">
            <line x1="45" y1="92" x2="45" y2="14" />
            <path d="M39 34h12l-2.5 11h-7z" />
          </g>
          <path className="studio-metronome-base" d="M17 86h56l4 18H13z" />
        </svg>
        <i ref={light} aria-hidden className="studio-beat-light" />
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          className="studio-key studio-tap flex-1"
          // Right when it's pressed. Letting go comes too late for a beat.
          onPointerDown={(e) => e.button === 0 && tap()}
          onKeyDown={(e) => {
            if (e.key !== " " && e.key !== "Enter") return;
            e.preventDefault();
            if (!e.repeat) tap();
          }}
        >
          Tap
        </button>
        {taps.length > 0 && <button type="button" className="studio-key" onClick={() => setTaps([])}>Clear</button>}
        {!taps.length && !listening && <button type="button" className="studio-key" onClick={() => void setListening(true)}>Listen for it</button>}
      </div>
    </div>
  );
}
