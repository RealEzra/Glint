import { useEffect, useRef, useState } from "react";
import { Minus, Music, Plus } from "lucide-react";
import { useSongPlays } from "@/components/studio/useSongPlays";
import { addTap, clamp, tapTempo } from "@/lib/studio/dsp";
import { LOOP_BARS, type LoopBars } from "@/lib/studio/loopStation";
import { useStudioStore } from "@/lib/studio/studioStore";
import { MAX_TEMPO, MIN_TEMPO } from "@/lib/studio/tools";
import { usePlayerStore } from "@/store/playerStore";

const along = () => usePlayerStore.getState().along();
const tidy = (bpm: number) => Math.round(clamp(bpm, MIN_TEMPO, MAX_TEMPO) * 10) / 10;
/** A held button starts to repeat after this, and then goes this fast. */
const HOLD_MS = 400;
const REPEAT_MS = 70;

/** How fast loops, drums and arpeggios go: with the song, or at a speed of their own. */
export function KeysTempo() {
  const { keysTempo, keysClick, keysLoopBars, change } = useStudioStore();
  const plays = useSongPlays();
  const [heard, setHeard] = useState(() => along()?.beatsPerMinute ?? 120);
  const [typed, setTyped] = useState<string | null>(null);
  const taps = useRef<number[]>([]);
  const held = useRef(0);
  useEffect(() => {
    const player = along();
    if (player) player.ownBpm = keysTempo;
    const look = () => setHeard(along()?.beatsPerMinute ?? 120);
    look();
    if (keysTempo !== null) return;
    const timer = window.setInterval(look, 500);
    return () => window.clearInterval(timer);
  }, [keysTempo]);
  useEffect(() => {
    const player = along();
    if (player) player.click = player.loops.countIn = keysClick;
  }, [keysClick]);
  useEffect(() => {
    const player = along();
    if (player) player.loops.bars = keysLoopBars;
  }, [keysLoopBars]);
  const stop = () => window.clearTimeout(held.current);
  useEffect(() => stop, []);

  const bpm = keysTempo ?? heard;
  const step = (by: number) => change({ keysTempo: tidy((Number.isInteger(by) ? Math.round : Number)(useStudioStore.getState().keysTempo ?? heard) + by) });
  const hold = (by: number) => {
    step(by);
    const again = () => {
      step(by);
      held.current = window.setTimeout(again, REPEAT_MS);
    };
    held.current = window.setTimeout(again, HOLD_MS);
  };
  const button = (by: number, label: string) => (
    <button
      type="button"
      className="studio-key studio-octave"
      aria-label={label}
      title={`${label}. Hold Shift for a tenth.`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        hold(e.shiftKey ? by / 10 : by);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      // From the keyboard, or a screen reader
      onClick={(e) => e.detail === 0 && step(by)}
    >
      {by > 0 ? <Plus aria-hidden /> : <Minus aria-hidden />}
    </button>
  );
  const enter = () => {
    const number = Number(typed?.replace(",", "."));
    if (typed !== null && number > 0) change({ keysTempo: tidy(number) });
    setTyped(null);
  };
  const tap = () => {
    taps.current = addTap(taps.current, performance.now());
    const found = tapTempo(taps.current);
    if (found) change({ keysTempo: tidy(found) });
  };

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span aria-hidden className="studio-engraved">Tempo</span>
      <div role="group" aria-label="Tempo of loops and drums" className="flex flex-wrap items-center gap-1.5">
        {button(-1, "Slower")}
        <label className="studio-tempo">
          <input
            inputMode="decimal"
            aria-label="Beats per minute"
            value={typed ?? `${Math.round(bpm * 10) / 10}`}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setTyped(e.target.value.slice(0, 6))}
            onBlur={enter}
            onKeyDown={(e) => {
              if (e.key === "Enter") enter();
              else if (e.key === "Escape") setTyped(null);
              else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                setTyped(null);
                step((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 0.1 : 1));
              }
            }}
          />
          <span aria-hidden>BPM</span>
        </label>
        {button(1, "Faster")}
        <button type="button" className="studio-key" title="Tap along a few times to set the tempo" onClick={tap}>Tap</button>
        {plays && <button type="button" className="studio-key" aria-pressed={keysTempo === null} title={keysTempo === null ? "Loops and drums go as fast as the song" : "Loops and drums keep their own speed, whatever the song does. Press to follow the song again."} onClick={() => change({ keysTempo: keysTempo === null ? tidy(bpm) : null })}>
          <Music aria-hidden /> Follow the song
        </button>}
        <button type="button" className="studio-key" aria-pressed={keysClick} title="A metronome. It also counts four beats before a loop records, and loops don't record it." onClick={() => change({ keysClick: !keysClick })}>Click</button>
      </div>
      <label className="ml-auto flex items-center gap-2 text-xs">
        <span className="studio-engraved">Loop length</span>
        <select className="studio-key studio-select" aria-label="Loop length" value={keysLoopBars ?? ""} onChange={(e) => change({ keysLoopBars: (Number(e.target.value) || null) as LoopBars | null })}>
          <option value="">Free</option>
          {LOOP_BARS.map((bars) => <option key={bars} value={bars}>{bars === 1 ? "1 bar" : `${bars} bars`}</option>)}
        </select>
      </label>
    </div>
  );
}
