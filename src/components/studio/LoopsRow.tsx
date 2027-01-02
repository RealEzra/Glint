import { useEffect, useRef, useState } from "react";
import { Library, Magnet, X } from "lucide-react";
import { LoopBook } from "@/components/studio/LoopBook";
import { useSongPlays } from "@/components/studio/useSongPlays";
import { useFrames } from "@/components/studio/Screen";
import type { LoopState } from "@/lib/studio/loopStation";
import { useStudioStore } from "@/lib/studio/studioStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

const SAYS: Record<LoopState, string> = { empty: "Record", ready: "Now play", counting: "Get ready", recording: "Recording", playing: "Playing", muted: "Muted" };
const DOES: Record<LoopState, string> = {
  empty: "Records the keys and drums, from the first note you play",
  ready: "It starts with your first note. Press again to cancel.",
  counting: "It records from the next bar. Press again to cancel.",
  recording: "Press to end it on the bar. It repeats from then on.",
  playing: "Press to mute it",
  muted: "Press to hear it again",
};

/** Four loops of what's played on the keys and drums, on top of each other. They go on while the song is paused. */
export function LoopsRow() {
  const along = usePlayerStore.getState().along();
  const station = along?.loops;
  const [loops, setLoops] = useState(station?.loops ?? []);
  const [tidy, setTidy] = useState(station?.tidy ?? true);
  const [open, setOpen] = useState(false);
  const follows = useStudioStore((s) => s.keysTempo === null);
  const plays = useSongPlays();
  const row = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!station) return;
    const show = () => {
      setLoops(station.loops);
      setTidy(station.tidy);
    };
    station.onChange = show;
    show();
    return () => void (station.onChange = () => {});
  }, [station]);
  useFrames(row, () => {
    if (!along || !station) return false;
    row.current!.querySelectorAll<HTMLElement>("[data-loop]").forEach((el, i) => el.style.setProperty("--at", `${station.progress(i, along.beats)}`));
    return station.loops.some((l) => l.state !== "empty" && l.state !== "ready");
  });
  if (!along || !station) return null;
  const clear = (i: number) => {
    const undo = station.clear(i);
    useMessageStore.getState().show(`Loop ${i + 1} is empty`, { undo });
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span aria-hidden className="studio-engraved">Loops</span>
        <div ref={row} role="group" aria-label="Loops" className="studio-loops">
          {loops.map(({ state }, i) => (
            <div key={i} data-loop={state} className="studio-loop">
              <button type="button" className="studio-pad" aria-label={`Loop ${i + 1}: ${SAYS[state]}`} title={DOES[state]} onClick={() => along.pressLoop(i)}>
                <i aria-hidden />
                <span>{SAYS[state]}</span>
              </button>
              {(state === "playing" || state === "muted") && <button type="button" className="studio-loop-clear" aria-label={`Empty loop ${i + 1}`} title="Empty" onClick={() => clear(i)}><X aria-hidden /></button>}
            </div>
          ))}
        </div>
        <button type="button" className="studio-key" aria-pressed={tidy} title="Moves each note of a loop onto the beat" onClick={() => setTidy((station.tidy = !tidy))}><Magnet aria-hidden /> Tidy up</button>
        <button type="button" className="studio-key" aria-pressed={open} aria-expanded={open} title="Keep these loops, or open ones you kept" onClick={() => setOpen(!open)}><Library aria-hidden /> Saved</button>
      </div>
      {open && <LoopBook along={along} canSave={loops.some((l) => l.beats > 0)} follows={plays && follows} />}
    </div>
  );
}
