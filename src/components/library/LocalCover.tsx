import { useEffect, useState } from "react";
import { loadLocalCover } from "@/lib/local/covers";
import type { LocalTrack } from "@/lib/local/types";
import { cn } from "@/lib/utils";

/** Cover art for a library song. Mounted only while on screen, so covers load as you scroll. */
export function LocalCover({ track, className }: { track: LocalTrack | undefined; className?: string }) {
  const [cover, setCover] = useState<{ track: LocalTrack; url: string | null } | null>(null);

  useEffect(() => {
    if (!track || track.missing) return;
    let cancelled = false;
    // Rows that only fly past while scrolling shouldn't read files
    const timer = window.setTimeout(() => {
      void loadLocalCover(track).then((url) => {
        if (!cancelled) setCover({ track, url });
      });
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [track]);

  const url = cover && cover.track === track ? cover.url : null;
  return (
    <div className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted/60 text-muted-foreground", className)}>
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <span aria-hidden>♪</span>}
    </div>
  );
}
