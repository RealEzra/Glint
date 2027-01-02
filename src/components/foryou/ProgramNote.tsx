import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useProgramStore } from "@/store/programStore";

/** Long enough to read, and then the page is free again. */
const SHOWN_MS = 11_000;

/** What there is to say about the song that plays. Shows nothing without a program. */
export function ProgramNote({ className }: { className?: string }) {
  const song = useProgramStore((s) => s.songs[s.place]);
  const { name, songs, place, stop } = useProgramStore();
  if (!song) return null;
  return (
    <div className={cn("flex items-start gap-2 rounded-2xl border border-primary/25 bg-primary/8 py-2 pl-3 pr-1", className)}>
      <div className="min-w-0 flex-1 py-0.5">
        <p className="truncate text-[11px] text-muted-foreground">{name} · {place + 1} of {songs.length}</p>
        <p className="text-sm font-semibold leading-snug">{song.title}</p>
        {song.text && <p className="text-xs text-muted-foreground">{song.text}</p>}
      </div>
      <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label="Stop showing this" title="Stop showing this. The music goes on." onClick={stop}><X className="h-3.5 w-3.5" /></Button>
    </div>
  );
}

/** The same above the player for a few seconds, each time a song begins. */
export function ProgramCard() {
  const place = useProgramStore((s) => (s.songs.length > 0 ? s.place : -1));
  const [shown, setShown] = useState(-1);
  useEffect(() => {
    setShown(place);
    if (place < 0) return;
    const timer = window.setTimeout(() => setShown(-1), SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [place]);
  return (
    <div role="status" className="pointer-events-none absolute inset-x-3 bottom-full mb-3 flex justify-center">
      {shown >= 0 && shown === place && <ProgramNote key={place} className="toast-anim pointer-events-auto w-full max-w-sm border-border bg-popover text-popover-foreground shadow-xl" />}
    </div>
  );
}
