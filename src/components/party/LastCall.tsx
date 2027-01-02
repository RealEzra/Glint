import { useEffect, useState } from "react";
import { InBackdrop } from "@/components/party/InBackdrop";
import { Met } from "@/components/party/Met";
import { calendarNow, useCalendarMoves } from "@/lib/clock";
import { isLastCall } from "@/lib/party/eggs";
import { usePartyStore } from "@/lib/party/partyStore";
import { useSummon } from "@/lib/party/summon";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

const LOOK_MS = 60_000;
/** The lamps take a while to go down again. */
const DIM_MS = 6000;

/** The day it was called last, so it's only once a night. */
let called = "";

const say = (text: string) => {
  const song = usePlayerStore.getState().track?.id;
  if (song) usePartyStore.getState().setNote({ song, text });
};

/** Deep in the night, with one song left, the lights go up a little as in a bar that closes. One more song, and they go down again. */
export function LastCall({ open }: { open: boolean }) {
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const song = usePlayerStore((s) => s.track?.id);
  const upcoming = usePlayerStore((s) => (s.repeat === "off" ? s.queue.length : Infinity));
  const moved = useCalendarMoves();
  const [lamps, setLamps] = useState<"off" | "up" | "down">("off");
  /** How many songs were left when it was called. */
  const [left, setLeft] = useState(0);
  const call = () => {
    setLeft(upcoming);
    setLamps("up");
  };
  useSummon("lastcall", call);
  useEffect(() => {
    if (!open) return setLamps("off");
    if (!isPlaying || lamps !== "off") return;
    const look = () => {
      const now = calendarNow();
      if (document.hidden || called === now.toDateString() || !isLastCall(useExtrasStore.getState().listeningHistory, upcoming, now)) return;
      called = now.toDateString();
      call();
    };
    look();
    const timer = window.setInterval(look, LOOK_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isPlaying, lamps, upcoming, moved]);
  useEffect(() => {
    // The last song has the lamps too
    if (lamps === "up") say("Last call");
  }, [lamps, song]);
  useEffect(() => {
    if (lamps !== "up") return;
    if (upcoming < left) setLeft(upcoming);
    if (upcoming <= left) return;
    say("One more, then.");
    setLamps("down");
  }, [lamps, upcoming, left]);
  useEffect(() => {
    if (lamps !== "down") return;
    const timer = window.setTimeout(() => setLamps("off"), DIM_MS);
    return () => window.clearTimeout(timer);
  }, [lamps]);
  if (!open || lamps === "off") return null;
  return (
    <InBackdrop>
      <div aria-hidden className="party-over party-lamps" data-lamps={lamps}>
        <Met id="lastcall" />
      </div>
    </InBackdrop>
  );
}
