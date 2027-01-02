import { useEffect, useRef, useState } from "react";
import { Repeat2, X } from "lucide-react";
import { HandsSender } from "../../src/lib/companion/phonePad";
import { playHands } from "./askGlint";
import { takeDial } from "./dial";
import { filterWords, turnFilter } from "./filterDial";

/** With nothing held or turned, the song comes back by itself. */
const CLOSES_AFTER = 60_000;

/** The dial turns the filter, and holding it down repeats the last beats. Closing this brings everything back. */
export function Remix({ title, onClose }: { title: string; onClose: () => void }) {
  const [filter, setFilter] = useState(0);
  const [loop, setLoop] = useState(false);
  const [lost, setLost] = useState(false);
  const [works, setWorks] = useState(true);
  const [problem, setProblem] = useState("");
  const sender = useRef<HandsSender | null>(null);

  useEffect(() => {
    const made = new HandsSender({
      send: playHands,
      onAnswer: (answer) => setWorks(answer.works),
      onLost: setLost,
      onNotAllowed: () => setProblem("Update Glint on your computer to remix here."),
    });
    // So Glint keeps what was just heard, for the first loop
    made.loop(false);
    sender.current = made;
    const letGo = () => setLoop(false);
    window.addEventListener("blur", letGo);
    const release = takeDial((move) => {
      if (move === "press") setLoop(true);
      else if (move === "back") onClose();
      else setFilter((now) => turnFilter(now, move === "next" ? 1 : -1));
    }, window, letGo);
    return () => {
      release();
      window.removeEventListener("blur", letGo);
      made.stop();
    };
  }, [onClose]);

  useEffect(() => sender.current?.touch(filter === 0 ? null : { x: filter, y: null }), [filter]);
  useEffect(() => sender.current?.loop(loop), [loop]);

  useEffect(() => {
    if (filter !== 0 || loop) return;
    const timer = window.setTimeout(onClose, CLOSES_AFTER);
    return () => window.clearTimeout(timer);
  }, [filter, loop, onClose]);

  const note = problem || (lost ? "Reconnecting…" : works ? "" : "Play your own music in Glint to remix it. Other apps' songs can't be changed.");
  return (
    <div className="dt-library dt-remix" role="dialog" aria-label="Remix">
      <div className="dt-library-head">
        <span className="dt-library-title">{title}</span>
        <button type="button" className="dt-btn dt-library-btn" aria-label="Close" onClick={onClose}><X size={22} /></button>
      </div>
      <div className="dt-remix-middle">
        <div className="dt-remix-words" role={note ? "alert" : undefined}>{note || filterWords(filter)}</div>
        <div className="dt-remix-bar" aria-hidden>
          <span className="dt-remix-fill" style={{ left: `${50 + Math.min(0, filter) / 2}%`, width: `${Math.abs(filter) / 2}%` }} />
          <span className="dt-remix-knob" style={{ left: `${50 + filter / 2}%` }} />
          <input
            type="range" min={-100} max={100} step={10} value={filter} aria-label="Filter" tabIndex={-1}
            onChange={(e) => setFilter(Number(e.target.value))}
          />
        </div>
        <div className="dt-remix-ends"><span>Bass</span><span>Treble</span></div>
      </div>
      <button
        type="button" className="dt-remix-loop" data-on={loop ? "true" : "false"} tabIndex={-1}
        onPointerDown={(e) => {
          // The touch stays with this button when the finger slides off it
          e.currentTarget.setPointerCapture(e.pointerId);
          setLoop(true);
        }}
        onPointerUp={() => setLoop(false)}
        onPointerCancel={() => setLoop(false)}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Repeat2 size={26} />
        <span>{loop ? "Repeating the last beats" : "Hold the dial or this to repeat the last beats"}</span>
      </button>
    </div>
  );
}
