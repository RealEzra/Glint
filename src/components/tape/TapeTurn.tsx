import { useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { Cassette } from "@/components/tape/Cassette";
import { Button } from "@/components/ui/button";
import { useTapeStore } from "@/store/tapeStore";

/** The same as in tape.css. */
const TURN_MS = 650;

/** Side A is over, and the tape waits for someone to turn it. Shows over every page. */
export function TapeTurn() {
  const deck = useTapeStore((s) => s.deck);
  const tape = useTapeStore((s) => s.tapes.find((t) => t.id === s.deck?.id));
  const { turnOver, eject } = useTapeStore.getState();
  const [turning, setTurning] = useState(false);
  if (!deck?.waiting || !tape) return null;
  const turn = () => {
    setTurning(true);
    window.setTimeout(() => {
      setTurning(false);
      turnOver();
    }, TURN_MS);
  };
  return (
    <div role="alertdialog" aria-label={`Side A of ${tape.label || "your mixtape"} is over`} className="tape-turn">
      <Cassette tape={tape} side={0} turning={turning} className="w-28 shrink-0" />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-semibold">Side A is over</p>
        <Button size="sm" autoFocus disabled={turning} onClick={turn}><RefreshCw /> Turn it over</Button>
      </div>
      <Button variant="ghost" size="icon-sm" className="self-start rounded-full" aria-label="Take the tape out" title="Take the tape out" onClick={eject}><X /></Button>
    </div>
  );
}
