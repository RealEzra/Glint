import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pause, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLyrics } from "@/hooks/useLyrics";
import { useRomanized } from "@/hooks/useRomanized";
import { effectsWork, useEffectsWork } from "@/lib/effects/available";
import { seeded } from "@/lib/foryou/random";
import { count } from "@/lib/history/yearReview";
import { keep } from "@/lib/keep";
import { catchRounds, type CatchGame, caughtPart, isMissing, NEW_CATCH, passCatch, pickWord } from "@/lib/lyrics/catchWord";
import { wordsKey } from "@/lib/lyrics/findWords";
import { lyricsPosition } from "@/lib/lyrics/tapTiming";
import { endsWithSong, keepBest, readBests, type TypeBests } from "@/lib/lyrics/typeAlong";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useEffectsStore } from "@/store/effectsStore";
import { usePlayerStore } from "@/store/playerStore";

type Track = NonNullable<ReturnType<typeof usePlayerStore.getState>["track"]>;

/** Often, because the voice has to be back as soon as its word is found. */
const LOOK_MS = 40;
const BESTS_KEY = "glint_catch_v1";

const newSeed = () => Math.floor(Math.random() * 2 ** 32);

function loadBests(): TypeBests {
  try {
    return readBests(JSON.parse(localStorage.getItem(BESTS_KEY) ?? "{}"));
  } catch {
    return {};
  }
}

/** Takes the singer out for a moment. Someone who took the voice out themselves keeps it out. */
function useHush() {
  const mine = useRef(false);
  const hush = useCallback((on: boolean) => {
    if (on === mine.current) return;
    const { effects, setEffects } = useEffectsStore.getState();
    if (on && (effects.cutVoice || !effectsWork())) return;
    mine.current = on;
    setEffects({ cutVoice: on });
  }, []);
  useEffect(() => () => hush(false), [hush]);
  return hush;
}

/** Whether this song has enough words for a game, and the song that's played with now. */
export function useCatchWord() {
  const track = usePlayerStore((s) => s.track);
  const { data } = useLyrics(track, Boolean(track));
  const [song, setSong] = useState<Track | null>(null);
  const can = useMemo(() => catchRounds(data?.syncedLines ?? [], track?.durationMs ?? 0, seeded(1)).length > 0, [data, track?.durationMs]);
  return { can, song, start: () => setSong(track), stop: () => setSong(null) };
}

const verdict = (part: number) =>
  part === 100 ? "Every single word!" : part >= 85 ? "The singer could take a day off." : part >= 60 ? "You know this one well." : part >= 30 ? "Half the song is in your head already." : "The singer needed you there. Listen once more and try again.";

/** Each line has lost a word. Pick it in time, and the singer never stops. */
export function CatchWord({ song: track, onEnd }: { song: Track; onEnd: () => void }) {
  const here = usePlayerStore((s) => s.track?.id === track.id);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const offsetMs = useAppStore((s) => s.lyricsOffsetMs);
  const works = useEffectsWork();
  const { data } = useLyrics(track);
  // In Latin letters when that's how they're shown
  const { lyrics } = useRomanized(data);
  const { durationMs } = track;
  const [seed, setSeed] = useState(newSeed);
  const rounds = useMemo(() => catchRounds(lyrics?.syncedLines ?? [], durationMs, seeded(seed)), [lyrics, durationMs, seed]);

  const [game, setGame] = useState<CatchGame>(NEW_CATCH);
  const [quiet, setQuiet] = useState(false);
  /** How the round before went, to show its word. */
  const [last, setLast] = useState<{ round: number; found: boolean } | null>(null);
  const [best, setBest] = useState<{ part: number; isNew: boolean } | null>(null);
  const latest = useRef(game);
  /** How much of the time to pick is over. Set directly. */
  const bar = useRef<HTMLSpanElement | null>(null);
  const againButton = useRef<HTMLButtonElement | null>(null);
  const lastAt = useRef(0);
  /** The song itself, to play it once more after the next one has begun. */
  const own = useRef(usePlayerStore.getState().localPlaying());
  const restarts = useRef(false);
  const offset = useRef(offsetMs);
  offset.current = offsetMs;
  const hush = useHush();
  const over = rounds.length > 0 && game.round >= rounds.length;

  const change = useCallback((next: CatchGame) => {
    const before = latest.current;
    if (next === before) return;
    latest.current = next;
    if (next.round > before.round) setLast({ round: next.round - 1, found: next.round === before.round + 1 && before.foundAt !== null });
    setGame(next);
  }, []);
  const position = () => lyricsPosition(usePlayerStore.getState(), offset.current, Date.now());

  const begin = useCallback(() => {
    const player = usePlayerStore.getState();
    latest.current = NEW_CATCH;
    setGame(NEW_CATCH);
    setLast(null);
    setBest(null);
    void player.seek(0);
    if (!player.isPlaying) void player.togglePlay();
  }, []);
  // From the start, and again with other words
  useEffect(begin, [begin, rounds]);

  useEffect(() => {
    if (here) {
      if (restarts.current) setSeed(newSeed());
      restarts.current = false;
      return;
    }
    hush(false);
    if (over) return;
    // Songs that blend hand over before the last line is through
    if (endsWithSong(rounds, lastAt.current, durationMs)) change(passCatch(rounds, latest.current, Infinity));
    else onEnd();
  }, [here, over, onEnd, change, hush, rounds, durationMs]);

  const again = async () => {
    if (here) return setSeed(newSeed());
    const player = usePlayerStore.getState();
    restarts.current = true;
    if (own.current && (await player.queueLocalTracks([own.current], "next"))) void player.nextTrack();
  };

  useEffect(() => {
    if (over) return;
    // The player needs a moment to go back to the start, and lines would pass until then
    let begun = false;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (usePlayerStore.getState().track?.id !== track.id) return;
      const at = position();
      if (!begun && at > 3000 && Date.now() - startedAt < 3000) return;
      begun = true;
      lastAt.current = at;
      const next = passCatch(rounds, latest.current, at);
      change(next);
      const missing = isMissing(rounds, next, at);
      hush(missing);
      setQuiet(missing);
      const round = rounds[next.round];
      const from = rounds[next.round - 1]?.timeMs ?? 0;
      if (bar.current && round && next.foundAt === null) bar.current.style.transform = `scaleX(${Math.max(0, Math.min(1, 1 - (at - from) / (round.untilMs - from)))})`;
    }, LOOK_MS);
    return () => {
      window.clearInterval(timer);
      hush(false);
    };
  }, [rounds, over, change, hush, track.id]);

  useEffect(() => {
    if (!over) return;
    const part = caughtPart(rounds, latest.current);
    const bests = loadBests();
    const song = wordsKey(track);
    setBest({ part: Math.max(bests[song] ?? 0, part), isNew: part > (bests[song] ?? 0) });
    keep(BESTS_KEY, JSON.stringify(keepBest(bests, song, part)));
    if (document.activeElement === document.body) againButton.current?.focus();
    // Only when the game ends
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over]);

  const pick = useCallback((choice: number) => {
    if (!usePlayerStore.getState().isPlaying) return;
    const next = pickWord(rounds, latest.current, choice, position());
    change(next);
    // Right away, and not with the next look
    if (next.foundAt !== null) hush(false);
  }, [rounds, change, hush]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || document.querySelector("[role=dialog][data-state=open], [role=menu]")) return;
      if ((e.target as HTMLElement).closest("input:not([type=range]), textarea, [contenteditable=true]")) return;
      const choice = ["1", "2", "3"].indexOf(e.key);
      if (e.key !== "Escape" && (choice < 0 || over)) return;
      e.preventDefault();
      // These are also moods
      e.stopPropagation();
      if (e.key === "Escape") onEnd();
      else if (!e.repeat) pick(choice);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onEnd, over, pick]);

  const round = rounds[game.round];
  const before = last && rounds[last.round];
  const found = game.foundAt !== null;

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col">
      <div className="type-along relative mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col justify-center overflow-y-auto px-5 sm:px-10">
        {over ? (
          <div role="status" className="type-result">
            <p className="text-6xl font-bold tabular-nums tracking-tight sm:text-7xl">{caughtPart(rounds, game)}%</p>
            <p className="mt-2 text-xl font-semibold">{verdict(caughtPart(rounds, game))}</p>
            {!here && <p className="mt-1 text-sm text-foreground/80">“{track.title}” by {track.artist}</p>}
            <p className="mt-1 text-sm text-foreground/80">{count(game.caught, "word")} of {rounds.length}, {game.bestStreak} in a row.</p>
            {best && best.part > 0 && <p className="mt-1 text-sm text-foreground/80">{best.isNew ? "That's your best for this song." : `Your best for this song is ${best.part}%.`}</p>}
          </div>
        ) : round && (
          <>
            <p className="type-next catch-last">
              {before && last && <>{before.before}<b data-found={last.found || undefined}>{before.word}</b>{before.after}</>}
            </p>
            <p className="type-line catch-line" key={game.round}>
              {round.before}
              <span className="catch-gap" data-found={found || undefined} data-quiet={(quiet && !found) || undefined}>{found ? round.word : <span className="sr-only">missing word</span>}</span>
              {round.after}
            </p>
            <span aria-hidden className="type-time" data-found={found || undefined}><span ref={bar} /></span>
            <div role="group" aria-label="Which word is missing?" className="catch-words">
              {round.choices.map((word, i) => (
                <button
                  key={`${game.round}-${i}`}
                  type="button"
                  aria-keyshortcuts={`${i + 1}`}
                  disabled={!isPlaying || game.wrong.includes(i) || (found && i !== round.right)}
                  data-wrong={game.wrong.includes(i) || undefined}
                  data-right={(found && i === round.right) || undefined}
                  // On the way down, since every moment counts
                  onPointerDown={(e) => e.button === 0 && pick(i)}
                  onClick={(e) => e.detail === 0 && pick(i)}
                >
                  <kbd aria-hidden>{i + 1}</kbd> <span>{word}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <section aria-label="Catch the word" className="play-tray mx-auto mb-4 w-[calc(100%-2.5rem)] max-w-[59rem]">
        <div className="flex min-h-9 flex-wrap items-center gap-x-5 gap-y-2 px-1 text-sm">
          {over ? null : isPlaying ? (
            <>
              <p className="tabular-nums"><b>{game.caught}</b> caught</p>
              <p className="tabular-nums"><b>{game.streak}</b> in a row</p>
              <p className={cn("min-w-0 flex-1 basis-44 text-foreground/75", game.round > 1 && "max-sm:hidden")}>
                {game.round > 1 ? "" : works ? "Pick the missing word before it's sung, or the singer stops." : "Pick the missing word before the next line."}
              </p>
            </>
          ) : (
            <p className="flex items-center gap-2"><Pause className="h-4 w-4" /> Paused. The song has to play for this.</p>
          )}
          <div className="ml-auto flex gap-1.5">
            {(here || own.current) && <Button ref={againButton} size="sm" variant={over ? "default" : "ghost"} className="rounded-full" onClick={() => void again()}><RotateCcw /> {over ? "Play again" : "Start over"}</Button>}
            <Button size="sm" variant="ghost" className="rounded-full" onClick={onEnd}><X /> Done</Button>
          </div>
        </div>
      </section>
    </div>
  );
}
