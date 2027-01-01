import { useEffect, useState } from "react";
import { loadLocalCover } from "@/lib/local/covers";
import type { LocalTrack } from "@/lib/local/types";
import { cn } from "@/lib/utils";

const KEPT = 400;
/** Covers that were shown lately, by the song's path. They're drawn at once when their row comes back, without waiting or fading. */
const shown = new Map<string, string>();

function remember(track: LocalTrack, url: string | null) {
  shown.delete(track.path);
  // One that couldn't be read may work the next time
  if (url) shown.set(track.path, url);
  if (shown.size > KEPT) shown.delete(shown.keys().next().value!);
}

interface Cover {
  track: LocalTrack | undefined;
  url: string | null;
  /** It came after its row was on screen, so it fades in. */
  late: boolean;
}

const recall = (track: LocalTrack | undefined): Cover => ({ track, url: (track && shown.get(track.path)) ?? null, late: false });

/** Cover art for a library song. Mounted only while on screen, so covers load as you scroll. */
export function LocalCover({ track, className }: { track: LocalTrack | undefined; className?: string }) {
  const [saved, setCover] = useState(() => recall(track));
  let cover = saved;
  if (cover.track !== track) setCover((cover = recall(track)));

  const ready = cover.url !== null;
  useEffect(() => {
    if (!track || track.missing || ready) return;
    let cancelled = false;
    // Rows that only fly past while scrolling shouldn't read files
    const timer = window.setTimeout(() => {
      void loadLocalCover(track).then((url) => {
        remember(track, url);
        if (!cancelled && url) setCover({ track, url, late: true });
      });
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [track, ready]);

  return (
    <div className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted/60 text-muted-foreground", className)}>
      {cover.url ? (
        <img
          src={cover.url}
          alt=""
          className={cn("h-full w-full object-cover", cover.late && "cover-late")}
          onLoad={(e) => (e.currentTarget.dataset.loaded = "")}
        />
      ) : (
        <span aria-hidden>♪</span>
      )}
    </div>
  );
}
