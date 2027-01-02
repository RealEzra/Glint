import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarHeart, Check, Copy, Flame, Loader2, Play, SkipForward, Volume2, X } from "lucide-react";
import { DailyPets } from "@/components/party/DailyPets";
import { SuggestBox } from "@/components/foryou/SuggestBox";
import { tintStyle, useTint, useTrackCover } from "@/components/foryou/tint";
import { LocalCover } from "@/components/library/LocalCover";
import { useTrackFinder } from "@/components/library/useLibrary";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useToday } from "@/hooks/useToday";
import { currentStreak, type Daily, DAILY_STEPS, dailyText, isDone, isSolved, pickDaily, triesText } from "@/lib/foryou/daily";
import { allAnswers, answerFor, MIN_SONGS, sameAnswer, suggest } from "@/lib/foryou/quiz";
import { useQuietMusic } from "@/lib/foryou/quietMusic";
import { SnippetPlayer, type SnippetState } from "@/lib/foryou/snippetPlayer";
import { countPlays } from "@/lib/local/smartPlaylists";
import type { LocalTrack } from "@/lib/local/types";
import { isDemoMode, isMainWindow } from "@/lib/runtime";
import { useDailyStore } from "@/store/dailyStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { useAskedWindow } from "@/store/windowStore";

/** For phones, where another service plays the music: the cover gets clearer instead. */
const BLUR_PX = [34, 26, 18, 12, 7, 3];
/** The song begins here, since its very first second often says nothing. */
const PART = 0.3;

const seconds = (n: number) => `${n} ${n === 1 ? "second" : "seconds"}`;

function Boxes({ size = "h-2.5" }: { size?: string }) {
  const tries = useDailyStore((s) => s.today?.tries) ?? [];
  const over = useDailyStore((s) => s.today !== null && isDone(s.today));
  return (
    <div aria-hidden className="flex gap-1.5">
      {DAILY_STEPS.map((step, i) => (
        <span key={step} className={`fy-try ${size} flex-1`} data-state={tries[i]?.kind ?? (i === tries.length && !over ? "now" : undefined)} />
      ))}
    </div>
  );
}

function Puzzle({ track, tracks, today, onClose }: { track: LocalTrack; tracks: LocalTrack[]; today: number; onClose: () => void }) {
  const record = useDailyStore();
  const daily = record.today!;
  const quiet = useQuietMusic();
  const hears = isMainWindow() || isDemoMode();
  const over = isDone(daily);
  const solved = isSolved(daily);
  const step = Math.min(daily.tries.length, DAILY_STEPS.length - 1);
  const [snippet, setSnippet] = useState<SnippetState>("loading");
  const [copied, setCopied] = useState(false);
  const player = useRef<SnippetPlayer | null>(null);
  const answers = useMemo(() => allAnswers(tracks, "sound"), [tracks]);
  const cover = useTrackCover(track);
  const streak = currentStreak(record, today);

  useEffect(() => {
    if (!hears) return;
    const snippets = new SnippetPlayer(setSnippet);
    player.current = snippets;
    snippets.open(track, PART);
    const stop = usePlayerStore.subscribe((s, before) => s.isPlaying && !before.isPlaying && snippets.stop());
    return () => {
      stop();
      snippets.close();
      player.current = null;
    };
  }, [track, hears]);

  const listen = (from: number) => {
    quiet.pause();
    player.current?.play(DAILY_STEPS[from]);
  };
  const pass = () => {
    record.answer({ kind: "skip" });
    if (step < DAILY_STEPS.length - 1) listen(step + 1);
  };
  const guess = (typed: ReturnType<typeof answerFor>) => {
    const right = sameAnswer(typed, answerFor(track, "sound"));
    record.answer(right ? { kind: "right" } : { kind: "wrong", label: typed.label });
    if (right || step < DAILY_STEPS.length - 1) listen(Math.min(step + 1, DAILY_STEPS.length - 1));
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(dailyText(daily, streak));
      setCopied(true);
    } catch {
      useMessageStore.getState().showError("The result couldn't be copied.");
    }
  };
  const playAll = (song: LocalTrack) => {
    player.current?.stop();
    quiet.forget();
    void usePlayerStore.getState().playLocalTracks([song]);
    onClose();
  };

  return (
    <div className="flex flex-1 flex-col gap-5">
      <div className="space-y-3 pr-9">
        <h2 className="flex items-center gap-2 text-lg font-bold"><CalendarHeart aria-hidden className="h-5 w-5" /> Song of the day</h2>
        <Boxes />
        <p role="status" className="sr-only">{triesText(daily, hears)}</p>
      </div>
      {over ? (
        <div className="fy-reveal flex flex-1 flex-col items-center justify-center gap-4 text-center">
          <LocalCover track={track} className="h-44 w-44 rounded-2xl shadow-xl" />
          <div role="status">
            <p className="text-sm font-semibold opacity-90">{solved ? `You got it after ${seconds(DAILY_STEPS[daily.tries.length - 1])}` : "Not this time. It was"}</p>
            <p className="text-balance text-2xl font-bold">{track.title}</p>
            <p className="opacity-85">{track.artist}</p>
          </div>
          <p className="flex items-center gap-1.5 text-sm">
            {streak > 0 ? <><Flame aria-hidden className="h-4 w-4" /> {streak === 1 ? "1 day" : `${streak} days in a row`}{record.best > streak && ` · Best: ${record.best}`}</> : "A new song comes tomorrow."}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="fy-button-soft" onClick={() => void copy()}>{copied ? <><Check /> Copied</> : <><Copy /> Copy result</>}</button>
            <button type="button" autoFocus className="fy-button" onClick={() => playAll(track)}><Play className="fill-current" /> Play the song</button>
          </div>
          <Lately tracks={tracks} onPlay={playAll} />
        </div>
      ) : (
        <>
          <div className="flex flex-1 flex-col items-center justify-center gap-3">
            {hears ? (
              <>
                <button type="button" onClick={() => listen(step)} disabled={snippet === "loading" || snippet === "failed"} aria-label={`Listen for ${seconds(DAILY_STEPS[step])}`} className="fy-listen">
                  {snippet === "playing" && <svg aria-hidden viewBox="0 0 100 100" className="fy-listen-ring" style={{ animationDuration: `${DAILY_STEPS[step]}s` }}><circle cx="50" cy="50" r="47" pathLength="1" /></svg>}
                  {snippet === "loading" ? <Loader2 className="h-10 w-10 animate-spin" /> : snippet === "playing" ? <Volume2 className="h-10 w-10" /> : <Play className="ml-1 h-10 w-10 fill-current" />}
                </button>
                <p className="text-sm opacity-90">{snippet === "failed" ? "This song can't be opened right now. Check that its folder can be reached." : seconds(DAILY_STEPS[step])}</p>
              </>
            ) : (
              <div role="img" aria-label="A blurred cover" className="h-52 w-52 overflow-hidden rounded-2xl shadow-xl">
                {cover ? <img src={cover} alt="" className="h-full w-full object-cover" style={{ filter: `blur(${BLUR_PX[step]}px)`, transform: "scale(1.25)" }} /> : <span className="flex h-full items-center justify-center text-5xl">♪</span>}
              </div>
            )}
          </div>
          {daily.tries.some((t) => t.kind === "wrong") && (
            <ul aria-label="Wrong answers" className="flex flex-wrap justify-center gap-1.5">
              {daily.tries.map((t, i) => t.kind === "wrong" && <li key={i} className="flex items-center gap-1 rounded-full bg-white/14 px-2.5 py-1 text-xs"><X aria-hidden className="h-3 w-3" /> {t.label}</li>)}
            </ul>
          )}
          <div className="min-h-52 space-y-2">
            <SuggestBox inputClass="fy-field h-11 text-base" label="Name of the song" placeholder="Type the song or artist" find={(typed) => suggest(answers, typed, 4)} onPick={guess} />
            <button type="button" className="fy-button-soft" onClick={pass}>
              <SkipForward /> {step < DAILY_STEPS.length - 1 ? (hears ? `Skip, and hear ${seconds(DAILY_STEPS[step + 1])}` : "Skip, and see more") : "Give up"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** The last days, each to play again. */
function Lately({ tracks, onPlay }: { tracks: LocalTrack[]; onPlay: (track: LocalTrack) => void }) {
  const lately = useDailyStore((s) => s.lately);
  const days = useMemo(() => lately.flatMap(({ day, path, solved }) => {
    const track = tracks.find((t) => t.path === path && !t.missing);
    return track ? [{ day, solved, track }] : [];
  }), [lately, tracks]);
  if (days.length === 0) return null;
  return (
    <section aria-label="The last days" className="w-full border-t border-white/15 pt-4">
      <ol className="flex flex-wrap justify-center gap-2.5">
        {days.map(({ day, solved, track }) => {
          const date = new Date(day * 86_400_000);
          const name = (weekday: "short" | "long") => date.toLocaleDateString(undefined, { weekday, timeZone: "UTC" });
          return (
            <li key={day}>
              <button type="button" className="fy-past-day" title={`${track.title} by ${track.artist}`} aria-label={`Play ${track.title} by ${track.artist}, from ${name("long")}. ${solved ? "You got it." : "You missed it."}`} onClick={() => onPlay(track)}>
                <span className="relative block">
                  <LocalCover track={track} className="h-11 w-11 rounded-lg" />
                  <span aria-hidden className="fy-past-mark" data-solved={solved}>{solved ? <Check /> : <X />}</span>
                </span>
                <span aria-hidden className="text-xs opacity-80">{name("short")}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Today's song for a card, and the window to guess it in. */
function useDaily(tracks: LocalTrack[]) {
  const today = useToday();
  const record = useDailyStore();
  const finder = useTrackFinder();
  /** The day it was opened on. Midnight doesn't end a game. */
  const [opened, setOpened] = useState<number | null>(null);
  const tint = useTint(null, "rose");
  const find = (daily: Daily | null) => (daily ? tracks.find((t) => t.path === daily.path && !t.missing) ?? null : null);
  const daily = record.today?.day === today ? record.today : null;
  const saved = useMemo(() => find(daily), [daily, tracks]); // eslint-disable-line react-hooks/exhaustive-deps
  const playing = useMemo(() => (opened !== null && record.today?.day === opened ? find(record.today) : null), [opened, record.today, tracks]); // eslint-disable-line react-hooks/exhaustive-deps
  const begin = () => {
    // Also when its file is gone since this morning
    if (!saved && (!daily || !isDone(daily))) {
      const counts = countPlays(useExtrasStore.getState().listeningHistory, finder);
      const track = pickDaily(tracks, (t) => counts.get(t.path)?.plays ?? 0, today, record.past);
      if (!track) return useMessageStore.getState().show("There's no song that fits today.");
      if (daily) useDailyStore.setState({ today: null });
      record.begin(today, track);
    }
    setOpened(today);
  };
  const dialog = opened !== null && playing && (
    <Dialog open onOpenChange={(open) => !open && setOpened(null)}>
      <DialogContent className="fy-card fy-game flex max-w-lg flex-col gap-4 border-0 outline-none max-sm:min-h-[calc(100dvh-3rem)] sm:min-h-[36rem]" style={tint} onKeyDown={(e) => !e.ctrlKey && !e.metaKey && e.stopPropagation()}>
        <DialogTitle className="sr-only">Song of the day</DialogTitle>
        <DialogDescription className="sr-only">Guess the song. Each try lets you hear a little more.</DialogDescription>
        <Puzzle track={playing} tracks={tracks} today={opened} onClose={() => setOpened(null)} />
      </DialogContent>
    </Dialog>
  );
  return { daily, saved, over: daily !== null && isDone(daily), streak: currentStreak(record, today), begin, dialog };
}

const streakText = (days: number) => (days === 1 ? "1 day" : `${days} days`);
const TodayBoxes = ({ begun }: { begun: boolean }) => (begun ? <Boxes size="h-2" /> : <span aria-hidden className="flex gap-1.5">{DAILY_STEPS.map((s) => <span key={s} className="fy-try h-2 flex-1" />)}</span>);

/** One song to guess each day, the same all day long. */
export function DailySong({ tracks }: { tracks: LocalTrack[] }) {
  const { daily, saved, over, streak, begin, dialog } = useDaily(tracks);
  const enough = tracks.length >= MIN_SONGS;
  useAskedWindow({ daily: begin }, enough);
  if (!enough) return null;
  return (
    <>
      <div className="fy-daily-box">
      <button type="button" onClick={begin} disabled={over && !saved} className="fy-card fy-game-card fy-daily" style={tintStyle(null, "rose")}>
        <CalendarHeart aria-hidden className="fy-game-icon" />
        <span className="relative flex min-w-0 flex-1 flex-col gap-3 text-left">
          <span>
            <span className="block text-lg font-bold">Song of the day</span>
            <span className="block text-sm opacity-90">{over ? "Done for today. A new one comes tomorrow." : daily?.tries.length ? "You're in the middle of it. Go on?" : "One song, six tries, and a little more to hear each time."}</span>
          </span>
          <span className="flex items-center gap-4">
            <span className="w-44"><TodayBoxes begun={daily !== null} /></span>
            {streak > 0 && <span className="flex items-center gap-1 text-xs font-semibold"><Flame aria-hidden className="h-3.5 w-3.5" /> {streakText(streak)}</span>}
          </span>
        </span>
      </button>
      <DailyPets streak={streak} solved={daily !== null && isSolved(daily)} />
      </div>
      {dialog}
    </>
  );
}

/** A small card on Home until today's song is guessed, and then the song. */
export function HomeDaily() {
  const tracks = useLibraryStore((s) => s.tracks);
  const { daily, saved, over, streak, begin, dialog } = useDaily(tracks);
  if (tracks.length < MIN_SONGS || (over && !saved)) return null;
  return (
    <>
      <section aria-label="Song of the day" className="fy-card fy-home-daily" style={tintStyle(null, "rose")}>
        {over && saved ? <LocalCover track={saved} className="h-12 w-12 rounded-xl" /> : <CalendarHeart aria-hidden className="h-8 w-8 shrink-0" />}
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate font-bold">{over && saved ? saved.title : "Song of the day"}</p>
          <p className="truncate text-sm opacity-90">{over && saved ? `${saved.artist} · ${isSolved(daily!) ? "You got today's song" : "Today's song"}` : daily?.tries.length ? "You're in the middle of it" : streak > 1 ? `${streakText(streak)} in a row so far` : "One song to guess, from your own library"}</p>
        </div>
        {!over && <div className="w-36 max-sm:order-last max-sm:w-full"><TodayBoxes begun={daily !== null} /></div>}
        {over && saved
          ? <button type="button" className="fy-button" aria-label={`Play ${saved.title}`} onClick={() => void usePlayerStore.getState().playLocalTracks([saved])}><Play className="fill-current" /> Play it all</button>
          : <button type="button" className="fy-button" onClick={begin}>{daily?.tries.length ? "Go on" : "Guess"}</button>}
      </section>
      {dialog}
    </>
  );
}
