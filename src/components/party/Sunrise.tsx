import { useEffect, useState } from "react";
import { InBackdrop } from "@/components/party/InBackdrop";
import { Met } from "@/components/party/Met";
import { calendarNow, useCalendarMoves } from "@/lib/clock";
import { madeItToMorning } from "@/lib/party/eggs";
import { useSummon } from "@/lib/party/summon";
import { usePartyStore } from "@/lib/party/partyStore";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

/** The day it was last shown, so it only rises once. */
let risen = "";

/** For people who listened through the whole night, the sun comes up in the Ambient player. */
export function Sunrise({ open }: { open: boolean }) {
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const [rising, setRising] = useState(false);
  const moved = useCalendarMoves();
  useSummon("morning", () => setRising(true));
  useEffect(() => {
    if (!open) return setRising(false);
    if (!isPlaying || rising) return;
    const look = () => {
      const now = calendarNow();
      if (document.hidden || risen === now.toDateString() || !madeItToMorning(useExtrasStore.getState().listeningHistory, now)) return;
      risen = now.toDateString();
      setRising(true);
      const song = usePlayerStore.getState().track?.id;
      if (song) usePartyStore.getState().setNote({ song, text: "You made it to morning" });
    };
    look();
    const timer = window.setInterval(look, 60_000);
    return () => window.clearInterval(timer);
  }, [open, isPlaying, rising, moved]);
  if (!open || !rising) return null;
  return (
    <InBackdrop>
      <div aria-hidden className="party-over">
        <Met id="morning" />
        <div className="party-sunrise" onAnimationEnd={(e) => e.target === e.currentTarget && setRising(false)}><i /></div>
      </div>
    </InBackdrop>
  );
}
