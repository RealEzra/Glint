import { useMemo } from "react";
import { LocalCover } from "@/components/library/LocalCover";
import { findCopy } from "@/lib/jam/match";
import type { JamSong } from "@/lib/jam/protocol";
import { largeSpotifyCover } from "@/lib/spotifyCover";
import { cn } from "@/lib/utils";
import { useLibraryStore } from "@/store/libraryStore";

/** The cover from this person's own copy, or the public one. Covers from files are never shared. */
export function JamCover({ song, large, className }: { song: JamSong; large?: boolean; className?: string }) {
  const tracks = useLibraryStore((s) => s.tracks);
  const own = useMemo(() => findCopy(tracks, song), [tracks, song]);
  if (own || !song.cover) return <LocalCover track={own ?? undefined} className={className} />;
  return (
    <div className={cn("shrink-0 overflow-hidden rounded-lg bg-muted/60", className)}>
      <img src={large ? largeSpotifyCover(song.cover) : song.cover} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
    </div>
  );
}
