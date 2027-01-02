import { useEffect, useRef, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { Cassette } from "@/components/tape/Cassette";
import { Button } from "@/components/ui/button";
import { Met } from "@/components/party/Met";
import type { LocalTrack } from "@/lib/local/types";
import type { Mixtape } from "@/lib/tape/mixtape";
import { useAppStore } from "@/store/appStore";
import { useTapeStore } from "@/store/tapeStore";

/** The same as in tape.css. */
const TURN_MS = 650;
/** Side C only says hello. */
const C_MS = 8000;

/** Side A is over, and the tape waits for someone to turn it. Shows over every page. */
export function TapeTurn() {
  const deck = useTapeStore((s) => s.deck);
  const tape = useTapeStore((s) => s.tapes.find((t) => t.id === s.deck?.id));
  const { turnOver, eject } = useTapeStore.getState();
  const ambient = useAppStore((s) => s.ambientOpen);
  const [turning, setTurning] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const waiting = Boolean(deck?.waiting && tape);
  // Only when nobody is in the middle of something, or the next space would turn the tape
  useEffect(() => {
    if (waiting && document.activeElement === document.body) button.current?.focus();
  }, [waiting]);
  if (deck?.extra && tape) return <SideC key={deck.extra.path} tape={tape} song={deck.extra} ambient={ambient} />;
  if (!deck?.waiting || !tape) return null;
  const turn = () => {
    setTurning(true);
    window.setTimeout(() => {
      setTurning(false);
      turnOver();
    }, TURN_MS);
  };
  return (
    <div role="alertdialog" aria-label={`Side A of ${tape.label || "your mixtape"} is over`} className="tape-turn" data-ambient={ambient || undefined}>
      <Cassette tape={tape} side={0} turning={turning} className="w-28 shrink-0" />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-semibold">Side A is over</p>
        <Button ref={button} size="sm" disabled={turning} onClick={turn}><RefreshCw /> Turn it over</Button>
      </div>
      <Button variant="ghost" size="icon-sm" className="self-start rounded-full" aria-label="Take the tape out" title="Take the tape out" onClick={eject}><X /></Button>
    </div>
  );
}

function SideC({ tape, song, ambient }: { tape: Mixtape; song: LocalTrack; ambient: boolean }) {
  const [here, setHere] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setHere(false), C_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!here) return null;
  return (
    <div role="status" className="tape-turn" data-ambient={ambient || undefined}>
      <Met id="side-c" />
      <Cassette tape={tape} isSideC className="w-28 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">There's always room for one more</p>
        <p className="truncate text-sm text-muted-foreground">{song.title}</p>
        <p className="truncate text-xs text-muted-foreground">{song.artist}</p>
      </div>
      <Button variant="ghost" size="icon-sm" className="self-start rounded-full" aria-label="Close" title="Close" onClick={() => setHere(false)}><X /></Button>
    </div>
  );
}
