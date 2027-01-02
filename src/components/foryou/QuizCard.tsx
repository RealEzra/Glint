import { useState } from "react";
import { BarChart3, CalendarDays, CalendarHeart, Disc3, type LucideIcon, MessageSquareQuote, Mic2, Play, Trophy, Volume2 } from "lucide-react";
import { QuizDialog } from "@/components/foryou/QuizDialog";
import { type TintName, tintStyle } from "@/components/foryou/tint";
import { MIN_SONGS, type QuizMode } from "@/lib/foryou/quiz";
import type { LocalTrack } from "@/lib/local/types";
import { isDemoMode, isMainWindow } from "@/lib/runtime";
import { useForYouStore } from "@/store/forYouStore";
import { usePlayerStore } from "@/store/playerStore";

const GAMES: { mode: QuizMode; title: string; desc: string; icon: LucideIcon; tint: TintName }[] = [
  { mode: "sound", title: "From the sound", desc: "One second is all you get", icon: Volume2, tint: "orange" },
  { mode: "lyrics", title: "From the lyrics", desc: "Which song has these words?", icon: Mic2, tint: "violet" },
  { mode: "cover", title: "From the cover", desc: "Which album is this blur?", icon: Disc3, tint: "teal" },
  { mode: "finish", title: "Finish the lyric", desc: "What's the next line?", icon: MessageSquareQuote, tint: "rose" },
  { mode: "first", title: "Which came first?", desc: "Four songs, one is the oldest", icon: CalendarDays, tint: "blue" },
  { mode: "plays", title: "Which did you play more?", desc: "How well do you know yourself?", icon: BarChart3, tint: "violet" },
  { mode: "since", title: "When did it start?", desc: "The month you first heard a song", icon: CalendarHeart, tint: "orange" },
];

/** Guess the song, with songs from the library. */
export function QuizCard({ tracks }: { tracks: LocalTrack[] }) {
  const best = useForYouStore((s) => s.best);
  const [mode, setMode] = useState<QuizMode | null>(null);
  /** The game stopped the music, which can go on afterwards. */
  const [paused, setPaused] = useState(false);
  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  // Snippets need files that Glint's own page can open. On Android, another service plays the music.
  const games = GAMES.filter((g) => g.mode !== "sound" || isMainWindow() || isDemoMode());

  const start = (next: QuizMode) => {
    if (next === "sound" && isPlaying) {
      setPaused(true);
      void togglePlay();
    }
    setMode(next);
  };

  return (
    <section aria-labelledby="fy-quiz" className="space-y-3">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 px-1">
        <h2 id="fy-quiz" className="text-lg font-semibold tracking-tight">Guess the song</h2>
        {paused && !isPlaying && track && mode === null && (
          <button
            type="button"
            className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            onClick={() => {
              setPaused(false);
              void togglePlay();
            }}
          >
            <Play className="h-3.5 w-3.5 fill-current" /> <span className="max-w-60 truncate">Go on with “{track.title}”</span>
          </button>
        )}
      </div>
      {tracks.length < MIN_SONGS ? (
        <div className="fy-empty">
          <Volume2 aria-hidden className="h-7 w-7 shrink-0 text-primary" />
          <p className="text-sm text-muted-foreground">This game plays with your own songs. Add at least {MIN_SONGS} to your library to try it.</p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {games.map(({ mode: id, title, desc, icon: Icon, tint }) => (
            <li key={id} className="min-w-0">
              <button type="button" onClick={() => start(id)} className="fy-card fy-game-card" style={tintStyle(null, tint)}>
                <Icon aria-hidden className="fy-game-icon" />
                <span className="relative min-w-0 text-left">
                  <span className="block text-lg font-bold">{title}</span>
                  <span className="block text-sm opacity-90">{desc}</span>
                  <span className="mt-3 flex items-center gap-1.5 text-xs font-medium opacity-90">
                    {best[id] ? <><Trophy aria-hidden className="h-3.5 w-3.5" /> Best: {best[id].points.toLocaleString()} points</> : "10 rounds"}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {mode && <QuizDialog mode={mode} tracks={tracks} onClose={() => setMode(null)} />}
    </section>
  );
}
