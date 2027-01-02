import { useMemo } from "react";
import { MoonStar, Play } from "lucide-react";
import { useTint, useTrackCover } from "@/components/foryou/tint";
import { LocalCover } from "@/components/library/LocalCover";
import { useTrackFinder } from "@/components/library/useLibrary";
import { useToday } from "@/hooks/useToday";
import { eveningNotes, songNames } from "@/lib/history/eveningAgain";
import { bestEvenings, eveningArtists, eveningTitle, type Sitting } from "@/lib/history/evenings";
import type { TrackFinder } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";
import { canPlayLocal } from "@/lib/runtime";
import { useExtrasStore } from "@/store/extrasStore";
import { nameSongs, useMessageStore } from "@/store/messageStore";
import { useProgramStore } from "@/store/programStore";

/** With fewer of its songs here, it wouldn't be the same evening. */
const ENOUGH = 0.5;

/** The songs of an evening that are in the library, in the order they were played. Null for each that isn't. */
const eveningCopies = (sitting: Sitting, finder: TrackFinder): (LocalTrack | null)[] =>
  sitting.plays.map((p) => {
    const track = finder.findSong(p.name, p.artist, p.durationMs);
    return track && !track.missing ? track : null;
  });

export const eveningTracks = (sitting: Sitting, finder: TrackFinder): LocalTrack[] => eveningCopies(sitting, finder).filter((t) => t !== null);

/** Plays it again from the first song to the last, and says for each what time it was. */
export function replayEvening(sitting: Sitting, finder: TrackFinder) {
  const notes = eveningNotes(sitting);
  const songs = eveningCopies(sitting, finder).flatMap((track, i) => (track ? [{ track, ...notes[i] }] : []));
  const tracks = songs.map((s) => s.track);
  void useProgramStore.getState().play(new Date(sitting.from).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }), songs);
  const gone = sitting.plays.length - tracks.length;
  useMessageStore.getState().show(`Playing ${nameSongs(tracks)} in the same order as then${gone > 0 ? `. ${gone} more ${gone === 1 ? "isn't" : "aren't"} in your library` : ""}`);
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

function EveningCard({ sitting, tracks, today, finder }: { sitting: Sitting; tracks: LocalTrack[]; today: number; finder: TrackFinder }) {
  const missing = useMemo(() => {
    const copies = eveningCopies(sitting, finder);
    return songNames(sitting.plays.filter((_, i) => !copies[i]));
  }, [sitting, finder]);
  const tint = useTint(useTrackCover(tracks[0]), "blue");
  const covers = [...new Map(tracks.map((t) => [t.album || t.path, t])).values()].slice(0, 4);
  return (
    <li className="fy-card flex min-w-0 flex-col gap-4 p-4" style={tint}>
      <div aria-hidden className="flex">
        {covers.map((t, i) => <LocalCover key={t.path} track={t} className={`h-14 w-14 rounded-xl shadow-lg ${i > 0 ? "-ml-4" : ""}`} />)}
      </div>
      <div className="flex-1 space-y-1">
        <h3 className="text-base font-bold leading-snug">{eveningTitle(sitting, today)}</h3>
        <p className="text-sm opacity-90">{clock(sitting.from)} to {clock(sitting.to)} · {sitting.plays.length} songs</p>
        <p className="line-clamp-2 text-sm opacity-85">{eveningArtists(sitting).join(", ")}</p>
        {missing.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer underline-offset-2 opacity-85 hover:underline">{missing.length === 1 ? "1 song isn't" : `${missing.length} songs aren't`} in your library</summary>
            <ul className="max-h-32 list-inside list-disc overflow-y-auto pt-1 text-xs opacity-90">{missing.map((name) => <li key={name}>{name}</li>)}</ul>
          </details>
        )}
      </div>
      <button type="button" className="fy-button self-start" onClick={() => replayEvening(sitting, finder)}><Play className="fill-current" /> Play that night again</button>
    </li>
  );
}

/** Whole evenings from the listening history, to hear again from start to end. */
export function Evenings() {
  const history = useExtrasStore((s) => s.listeningHistory);
  const finder = useTrackFinder();
  const today = useToday();
  const evenings = useMemo(
    () => !canPlayLocal() ? [] : bestEvenings(history, today, 12)
      .map((sitting) => ({ sitting, tracks: eveningTracks(sitting, finder) }))
      .filter(({ sitting, tracks }) => tracks.length >= Math.max(3, sitting.plays.length * ENOUGH))
      .slice(0, 3),
    [history, today, finder]
  );
  if (evenings.length === 0) return null;
  return (
    <section aria-labelledby="fy-evenings" className="space-y-3">
      <h2 id="fy-evenings" className="flex items-center gap-2 px-1 text-lg font-semibold tracking-tight"><MoonStar aria-hidden className="h-4.5 w-4.5 text-primary" /> Evenings to play again</h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {evenings.map(({ sitting, tracks }) => <EveningCard key={sitting.from} sitting={sitting} tracks={tracks} today={today} finder={finder} />)}
      </ul>
    </section>
  );
}
