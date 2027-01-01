import { type ReactNode, useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLyricLoop } from "@/hooks/useLyricLoop";
import { useSongLoop } from "@/hooks/useSongLoop";
import { formatDuration } from "@/lib/utils";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";
import { useWindowStore } from "@/store/windowStore";

/** Chooses lines of the lyrics page to repeat. `bar` goes above the lyrics. */
export function useRepeatLines() {
  const lyrics = useLyricLoop();
  const loop = useSongLoop();
  const song = usePlayerStore((s) => s.track?.id);
  const localActive = usePlayerStore((s) => s.localActive);
  const [choosing, setChoosing] = useState<{ song: string | undefined; first: number | null } | null>(null);
  const [tooShort, setTooShort] = useState(false);

  // The lines of the next song are others
  const active = lyrics && choosing?.song === song ? choosing : null;
  const start = () => {
    setTooShort(false);
    setChoosing({ song, first: null });
  };
  const stop = () => setChoosing(null);
  const finish = (worked: boolean) => (worked ? stop() : (start(), setTooShort(true)));

  const isActive = active !== null;
  useEffect(() => {
    if (!isActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      setChoosing(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isActive]);

  let bar: ReactNode = null;
  if (active) {
    bar = (
      <RepeatBar text={tooShort ? "That's too short to repeat. Choose the first line." : active.first === null ? "Choose the first line to repeat." : "Now choose the last line. It can be the same one."}>
        <Button size="sm" className="rounded-full" onClick={() => finish(lyrics!.repeatVerse())}>This verse</Button>
        <Button size="sm" variant="ghost" className="rounded-full" onClick={stop}>Cancel</Button>
      </RepeatBar>
    );
  } else if (loop) {
    bar = (
      <RepeatBar text={`Repeating ${formatDuration(loop.from)} to ${formatDuration(loop.to)}`}>
        {lyrics && <Button size="sm" variant="ghost" className="rounded-full" onClick={start}>Other lines</Button>}
        <Button size="sm" variant="ghost" className="rounded-full" onClick={() => useWindowStore.getState().ask("timers")}>{localActive ? "Practice" : "Adjust"}</Button>
        <Button size="sm" variant="ghost" className="rounded-full" onClick={() => useExtrasStore.getState().clearLoop()}><X /> Stop repeating</Button>
      </RepeatBar>
    );
  }
  const onPick = (timeMs: number) => (active!.first === null ? (setTooShort(false), setChoosing({ song, first: timeMs })) : finish(lyrics!.repeat(active!.first, timeMs)));
  return { canStart: Boolean(lyrics) && !active && !loop, start, bar, picking: active && { first: active.first, onPick } };
}

function RepeatBar({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="relative z-10 mx-auto w-full max-w-5xl px-5 pb-1 sm:px-10">
      <div className="flex min-h-11 flex-wrap items-center gap-x-2 rounded-3xl bg-foreground/8 py-1 pl-4 pr-1.5">
        <p role="status" className="min-w-0 flex-1 basis-56 text-sm font-medium tabular-nums">{text}</p>
        <div className="-ml-3 flex flex-wrap items-center gap-1 sm:ml-0">{children}</div>
      </div>
    </div>
  );
}
