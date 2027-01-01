import { useMemo } from "react";
import { ExternalLink, Play } from "lucide-react";
import { useTint } from "@/components/foryou/tint";
import { useTrackFinder } from "@/components/library/useLibrary";
import { useReplay } from "@/components/library/useReplay";
import { useToday } from "@/hooks/useToday";
import { memoriesFor, type Memory } from "@/lib/foryou/memories";
import { useExtrasStore } from "@/store/extrasStore";
import { useTrackCover } from "@/components/foryou/tint";

function MemoryCard({ memory, plays, run }: { memory: Memory; plays: boolean; run: () => void }) {
  const { song } = memory;
  const finder = useTrackFinder();
  // The history only keeps tiny covers of songs from files
  const track = useMemo(() => finder.findSong(song.name, song.artist, song.durationMs), [finder, song]);
  const cover = useTrackCover(track) ?? song.albumArt ?? null;
  const tint = useTint(cover, "teal");
  return (
    <li className="fy-card flex min-w-0 flex-col gap-4 p-4" style={tint}>
      <div className="flex-1 space-y-1">
        <h3 className="text-base font-bold leading-snug">{memory.title}</h3>
        <p className="text-sm opacity-90">{memory.text}</p>
      </div>
      <button type="button" onClick={run} aria-label={plays ? `Play ${song.name} by ${song.artist}` : `Find ${song.name} by ${song.artist} on Spotify`} className="fy-song">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/15">
          {cover ? <img src={cover} alt="" className="h-full w-full object-cover" /> : "♪"}
        </span>
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm font-semibold">{song.name}</span>
          <span className="block truncate text-xs opacity-85">{song.artist}</span>
        </span>
        {plays ? <Play aria-hidden className="mr-1 h-4 w-4 shrink-0 fill-current" /> : <ExternalLink aria-hidden className="mr-1 h-4 w-4 shrink-0" />}
      </button>
    </li>
  );
}

/** Looks back at the listening history. Shows nothing while there's nothing true to tell. */
export function Memories() {
  const history = useExtrasStore((s) => s.listeningHistory);
  const today = useToday();
  const memories = useMemo(() => memoriesFor(history, today), [history, today]);
  const replay = useReplay();
  if (memories.length === 0) return null;
  return (
    <section aria-labelledby="fy-memories" className="space-y-3">
      <h2 id="fy-memories" className="px-1 text-lg font-semibold tracking-tight">Memories</h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:auto-cols-fr xl:grid-flow-col xl:grid-cols-none">
        {memories.map((m) => <MemoryCard key={m.kind} memory={m} {...replay(m.song)} />)}
      </ul>
    </section>
  );
}
