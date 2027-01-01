import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useMet } from "@/components/party/Met";
import { Button } from "@/components/ui/button";
import type { ListeningRecord } from "@/lib/history/types";
import { bowLights } from "@/lib/lights/bow";
import { usePartyStore } from "@/lib/party/partyStore";
import { passMilestone } from "@/lib/party/surprises";
import { isCovered, isTyping } from "@/lib/playerKeys";
import { useExtrasStore } from "@/store/extrasStore";

const STAYS_S = 20;

interface Milestone {
  mark: number;
  song: ListeningRecord;
}

/** Celebrates the 100th, 1,000th, 5,000th and 10,000th play, once each. `quiet` lets them pass without a card. */
export function MilestoneCard({ quiet }: { quiet: boolean }) {
  const [shown, setShown] = useState<Milestone | null>(null);
  const quietNow = useRef(quiet);
  quietNow.current = quiet;

  useEffect(() => {
    const look = (now: ListeningRecord[], before: number) => {
      const { reached, setReached } = usePartyStore.getState();
      const passed = passMilestone(reached, before, now.length);
      if (passed.reached !== reached) setReached(passed.reached);
      if (!passed.celebrate || quietNow.current) return;
      setShown({ mark: passed.celebrate, song: now[now.length - 1] });
      bowLights();
    };
    const { listeningHistory } = useExtrasStore.getState();
    look(listeningHistory, listeningHistory.length);
    return useExtrasStore.subscribe((s, old) => {
      if (s.listeningHistory !== old.listeningHistory) look(s.listeningHistory, old.listeningHistory.length);
    });
  }, []);

  useEffect(() => {
    if (!shown) return;
    let seen = 0;
    // Only while someone could see it, so it's still there when Glint comes back from the tray
    const timer = window.setInterval(() => {
      if (!document.hidden && ++seen >= STAYS_S) setShown(null);
    }, 1000);
    // Before the Ambient player behind it takes the key
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || isTyping(e.target) || isCovered()) return;
      e.preventDefault();
      setShown(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [shown]);

  useMet("milestone", shown !== null && !quiet);
  if (!shown || quiet) return null;
  const { mark, song } = shown;
  const number = mark.toLocaleString();
  return (
    <section
      role="status"
      aria-label={`Song ${number}`}
      className="party-milestone"
    >
      <div aria-hidden className="party-milestone-fill" />
      <Button variant="ghost" size="icon-sm" aria-label="Dismiss" className="absolute right-2 top-2 z-10 rounded-full" onClick={() => setShown(null)}>
        <X />
      </Button>
      <div className="relative flex items-center gap-4">
        {song.albumArt && <img src={song.albumArt} alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover shadow-md" />}
        <div className="min-w-0 pr-8">
          <p className="text-2xl font-extrabold leading-tight tracking-tight text-primary">Song {number}!</p>
          <p className="mt-1 line-clamp-2 text-sm font-semibold">{song.name}</p>
          <p className="truncate text-xs text-muted-foreground">{song.artist}</p>
        </div>
      </div>
      <p className="relative mt-3 text-xs text-muted-foreground">That's how many songs you've played with Glint. Thanks for listening here.</p>
    </section>
  );
}
