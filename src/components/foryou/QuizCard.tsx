import { useMemo, useState } from "react";
import { BarChart3, CalendarDays, CalendarHeart, Disc3, type LucideIcon, MessageSquareQuote, Mic2, Trophy, Volume2 } from "lucide-react";
import { QuizDialog } from "@/components/foryou/QuizDialog";
import { type TintName, tintStyle } from "@/components/foryou/tint";
import { useTrackFinder } from "@/components/library/useLibrary";
import { MIN_SONGS, type QuizMode } from "@/lib/foryou/quiz";
import { canAskPlays } from "@/lib/foryou/quizRounds";
import { countPlays } from "@/lib/local/smartPlaylists";
import type { LocalTrack } from "@/lib/local/types";
import { isDemoMode, isMainWindow } from "@/lib/runtime";
import { useExtrasStore } from "@/store/extrasStore";
import { useForYouStore } from "@/store/forYouStore";
import { type AskedWindow, useAskedWindow } from "@/store/windowStore";

const GAMES: { mode: QuizMode; title: string; desc: string; icon: LucideIcon; tint: TintName }[] = [
  { mode: "sound", title: "From the sound", desc: "One second is all you get", icon: Volume2, tint: "orange" },
  { mode: "lyrics", title: "From the lyrics", desc: "Which song has these words?", icon: Mic2, tint: "violet" },
  { mode: "cover", title: "From the cover", desc: "Which album is this blur?", icon: Disc3, tint: "teal" },
  { mode: "finish", title: "Finish the lyric", desc: "What's the next line?", icon: MessageSquareQuote, tint: "rose" },
  { mode: "first", title: "Which came first?", desc: "Four songs, one is the oldest", icon: CalendarDays, tint: "blue" },
  { mode: "plays", title: "Which did you play more?", desc: "How well do you know yourself?", icon: BarChart3, tint: "violet" },
  { mode: "since", title: "When did it start?", desc: "The month you first heard a song", icon: CalendarHeart, tint: "orange" },
];

/** Games with songs from the library. */
export function QuizCard({ tracks }: { tracks: LocalTrack[] }) {
  const best = useForYouStore((s) => s.best);
  const [mode, setMode] = useState<QuizMode | null>(null);
  const history = useExtrasStore((s) => s.listeningHistory);
  const finder = useTrackFinder();
  const knowsPlays = useMemo(() => {
    const counts = countPlays(history, finder);
    return canAskPlays(tracks, (t) => counts.get(t.path)?.plays ?? 0);
  }, [tracks, history, finder]);
  // Snippets need files that Glint's own page can open. On Android, another service plays the music.
  const games = GAMES.filter((g) => g.mode !== "sound" || isMainWindow() || isDemoMode());

  useAskedWindow(
    Object.fromEntries(games.filter((g) => g.mode !== "plays" || knowsPlays).map((g): [AskedWindow, () => void] => [`quiz-${g.mode}`, () => setMode(g.mode)])),
    tracks.length >= MIN_SONGS
  );

  return (
    <section aria-labelledby="fy-quiz" className="space-y-3">
      <h2 id="fy-quiz" className="px-1 text-lg font-semibold tracking-tight">Games</h2>
      {tracks.length < MIN_SONGS ? (
        <div className="fy-empty">
          <Volume2 aria-hidden className="h-7 w-7 shrink-0 text-primary" />
          <p className="text-sm text-muted-foreground">These games play with your own songs. Add at least {MIN_SONGS} to your library to try them.</p>
        </div>
      ) : (
        <ul className="fy-games">
          {games.map(({ mode: id, title, desc, icon: Icon, tint }) => {
            const waits = id === "plays" && !knowsPlays;
            return (
            <li key={id} className="min-w-0">
              <button type="button" disabled={waits} onClick={() => setMode(id)} className="fy-card fy-game-card" style={tintStyle(null, tint)}>
                <Icon aria-hidden className="fy-game-icon" />
                <span className="relative min-w-0 text-left">
                  <span className="block text-lg font-bold">{title}</span>
                  <span className="block text-sm opacity-90">{waits ? "Listen for a while longer, then you can play this" : desc}</span>
                  {!waits && <span className="mt-3 flex items-center gap-1.5 text-xs font-medium opacity-90">
                    {best[id] ? <><Trophy aria-hidden className="h-3.5 w-3.5" /> Best: {best[id].points.toLocaleString()} points</> : "10 rounds"}
                  </span>}
                </span>
              </button>
            </li>
            );
          })}
        </ul>
      )}
      {mode && <QuizDialog mode={mode} tracks={tracks} onClose={() => setMode(null)} />}
    </section>
  );
}
