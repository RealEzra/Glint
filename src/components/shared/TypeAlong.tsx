import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Languages, Pause, RotateCcw, Users, X } from "lucide-react";
import { TypeBunnies } from "@/components/party/TypeBunnies";
import { Button } from "@/components/ui/button";
import { useLyrics } from "@/hooks/useLyrics";
import { useRomanized } from "@/hooks/useRomanized";
import { count } from "@/lib/history/yearReview";
import { keep } from "@/lib/keep";
import { wordsKey } from "@/lib/lyrics/findWords";
import { lyricsPosition } from "@/lib/lyrics/tapTiming";
import { canRomanize } from "@/lib/lyrics/romanize";
import { accuracy, charsBehind, composed, endsWithSong, hasOwnKeyboard, keepBest, mayType, NEW_GAME, originalBehind, passTime, readBests, type TypeBests, typedPart, type TypeGame, type TypeLine, typeLines, typeText } from "@/lib/lyrics/typeAlong";
import { NO_TALLIES, partsOf, sideOf, SIDES, type Tallies, typeForTwo, winnerOf } from "@/lib/lyrics/typeTwo";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

type Track = ReturnType<typeof usePlayerStore.getState>["track"];

const LOOK_MS = 100;
/** The last line ends with the song, often in the middle of a word. Until the typing stops for this long, keys do nothing. */
const CALM_MS = 1000;
const BESTS_KEY = "glint_typing_v1";
const LATIN_KEY = "glint_typing_latin";
const NO_LINES: TypeLine[] = [];

function loadBests(): TypeBests {
  try {
    return readBests(JSON.parse(localStorage.getItem(BESTS_KEY) ?? "{}"));
  } catch {
    return {};
  }
}

/** Whether there are lines to type for this song, and the song that's typed now. */
export function useTypeAlong() {
  const track = usePlayerStore((s) => s.track);
  const { data } = useLyrics(track, Boolean(track));
  const [song, setSong] = useState<Track | null>(null);
  return { can: Boolean(data?.syncedLines.length), song, start: () => setSong(track), stop: () => setSong(null) };
}

const verdict = (part: number) =>
  part === 100 ? "Every single letter!" : part >= 85 ? "The singer could barely keep up with you." : part >= 60 ? "You know this one well." : part >= 30 ? "Your fingers are warm now." : "That was a fast one. Slow the song down and try again.";

/** Type each line while it's sung. The result stays when the next song begins. */
export function TypeAlong({ song: track, onEnd }: { song: NonNullable<Track>; onEnd: () => void }) {
  const here = usePlayerStore((s) => s.track?.id === track.id);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const offsetMs = useAppStore((s) => s.lyricsOffsetMs);
  const { data } = useLyrics(track);
  const { durationMs } = track;
  // Songs in Japanese, Russian and so on can be typed in Latin letters, with the line itself above them
  const otherScript = useMemo(() => Boolean(data?.syncedLines.some((l) => canRomanize(l.text))), [data]);
  const shownLatin = useAppStore((s) => s.romanizedLyrics !== "off");
  const [latin, setLatin] = useState(() => {
    const saved = localStorage.getItem(LATIN_KEY);
    return saved ? saved === "1" : shownLatin || !hasOwnKeyboard(navigator.languages ?? []);
  });
  const { lyrics, waits } = useRomanized(data, latin ? "instead" : "off");
  const lines = useMemo(() => (waits ? NO_LINES : typeLines(lyrics?.syncedLines ?? [], durationMs)), [lyrics, waits, durationMs]);
  const originals = useMemo(() => new Map(latin && otherScript ? data?.syncedLines.map((l) => [l.timeMs, l.text]) : []), [latin, otherScript, data]);
  const changeLetters = () => {
    keep(LATIN_KEY, latin ? "0" : "1");
    setLatin(!latin);
  };

  const [game, setGame] = useState<TypeGame>(NEW_GAME);
  /** Two people on one keyboard, and what each has typed. */
  const [two, setTwo] = useState(false);
  const [tallies, setTallies] = useState<Tallies>(NO_TALLIES);
  const latestTallies = useRef(tallies);
  const [ahead, setAhead] = useState(false);
  const [best, setBest] = useState<{ part: number; isNew: boolean } | null>(null);
  const latest = useRef(game);
  /** What sings along: how much of the line's time is over. Set directly, ten times a second. */
  const bar = useRef<HTMLSpanElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const againButton = useRef<HTMLButtonElement | null>(null);
  /** What a phone keyboard already gave of the word it's still putting together. */
  const given = useRef("");
  /** Where the song was when it was last looked at. */
  const lastAt = useRef(0);
  /** The song itself, to play it once more after the next one has begun. */
  const own = useRef(usePlayerStore.getState().localPlaying());
  const restarts = useRef(false);
  const offset = useRef(offsetMs);
  offset.current = offsetMs;
  const over = lines.length > 0 && game.line >= lines.length;

  const change = useCallback((next: TypeGame) => {
    if (next === latest.current) return;
    latest.current = next;
    setGame(next);
  }, []);
  const changeTallies = useCallback((next: Tallies) => {
    latestTallies.current = next;
    setTallies(next);
  }, []);
  const position = () => lyricsPosition(usePlayerStore.getState(), offset.current, Date.now());

  const begin = useCallback(() => {
    const player = usePlayerStore.getState();
    change(NEW_GAME);
    changeTallies(NO_TALLIES);
    setBest(null);
    void player.seek(0);
    if (!player.isPlaying) void player.togglePlay();
    input.current?.focus();
  }, [change, changeTallies]);
  // From the start, and again when the lines turn into Latin letters or someone joins
  const ready = lines.length > 0;
  useEffect(() => {
    if (ready) begin();
  }, [begin, ready, lines, two]);

  useEffect(() => {
    if (here) {
      if (restarts.current) begin();
      restarts.current = false;
    } else if (!over) {
      // Songs that blend hand over before the last line is through
      if (endsWithSong(lines, lastAt.current, durationMs)) change(passTime(lines, latest.current, Infinity));
      else onEnd();
    }
  }, [here, over, onEnd, begin, change, lines, durationMs]);

  const again = async () => {
    if (here) return begin();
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
      const next = passTime(lines, latest.current, at);
      change(next);
      const line = lines[next.line];
      setAhead(!mayType(lines, next, at));
      const from = lines[next.line - 1]?.timeMs ?? 0;
      if (bar.current && line) bar.current.style.transform = `scaleX(${Math.max(0, Math.min(1, (at - from) / (line.untilMs - from)))})`;
    }, LOOK_MS);
    return () => window.clearInterval(timer);
  }, [lines, over, change, track.id]);

  useEffect(() => {
    // What two typed together is nobody's best
    if (!over || two) return;
    const part = typedPart(lines, latest.current);
    const bests = loadBests();
    const song = wordsKey(track);
    setBest({ part: Math.max(bests[song] ?? 0, part), isNew: part > (bests[song] ?? 0) });
    keep(BESTS_KEY, JSON.stringify(keepBest(bests, song, part)));
    // Only when the game ends
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("[role=dialog][data-state=open]")) return;
      e.preventDefault();
      onEnd();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onEnd]);

  // Everything that's typed belongs to the game, not to Glint's shortcuts
  useEffect(() => {
    let calm = 0;
    let quiet = over;
    const settle = () => {
      window.clearTimeout(calm);
      calm = window.setTimeout(() => {
        quiet = false;
        // Unless someone is somewhere else already
        if (document.activeElement === document.body) againButton.current?.focus();
      }, CALM_MS);
    };
    if (over) settle();
    const onKey = (e: KeyboardEvent) => {
      if ((e.key.length !== 1 && e.key !== "Enter") || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector("[role=dialog][data-state=open], [role=menu]")) return;
      const at = e.target as HTMLElement;
      if (at === input.current || at.closest("input:not([type=range]), textarea, [contenteditable=true]")) return;
      // Someone who got to a button with the keyboard wants to press it
      if (!quiet && (e.key === " " || e.key === "Enter") && at.matches("button:focus-visible")) return;
      if (over && !quiet) return;
      e.stopPropagation();
      if (over) {
        e.preventDefault();
        settle();
      } else if (e.key !== "Enter") input.current?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(calm);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [over]);

  const type = (text: string) => {
    if (!text) return;
    if (!two) return change(typeText(lines, latest.current, text, position()));
    const next = typeForTwo(lines, latest.current, latestTallies.current, text, position());
    change(next.game);
    changeTallies(next.tallies);
  };
  const read = (field: HTMLInputElement) => {
    const typed = field.value;
    field.value = "";
    type(composed(given.current, typed));
    given.current = "";
  };
  const onInput = (e: FormEvent<HTMLInputElement>) => {
    if (!(e.nativeEvent as InputEvent).isComposing) return read(e.currentTarget);
    // Phone keyboards put a word together first. Its letters count right away, but Japanese ones aren't done yet.
    const { value } = e.currentTarget;
    const due = lines[latest.current.line]?.letters[latest.current.at]?.key ?? "";
    if (!/^[\p{Script=Latin}'’]+$/u.test(value) || !/\p{Script=Latin}/u.test(due)) return;
    type(composed(given.current, value));
    given.current = value;
  };

  const line = lines[game.line];
  const behind = line ? charsBehind(line, game.at) : 0;
  const part = typedPart(lines, game);
  const parts = partsOf(lines, tallies);
  const winner = winnerOf(parts, tallies);
  const side = sideOf(game.line);
  const original = line && Array.from(originals.get(line.timeMs) ?? "");
  const lit = line && original ? originalBehind(original, line, game.at) : 0;

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col">
      <div className="type-along relative mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col justify-center overflow-hidden px-5 sm:px-10" data-side={two && !over ? side : undefined}>
        {two && !over && line && (
          <div className="type-sides" role="group" aria-label="Who types now">
            {SIDES.map((name, i) => <p key={name} data-due={i === side || undefined} data-two={i === 1 || undefined}><b>{name}</b> <span className="tabular-nums">{parts[i]}%</span></p>)}
          </div>
        )}
        {over && two ? (
          <div role="status">
            <p className="text-4xl font-bold tracking-tight sm:text-5xl">{winner === null ? "It's a tie!" : `${SIDES[winner]} wins!`}</p>
            <ul className="type-scores">
              {SIDES.map((name, i) => (
                <li key={name} data-two={i === 1 || undefined} data-wins={winner === i || undefined}>
                  <span className="text-lg font-semibold">{name}</span>
                  <span className="text-5xl font-bold tabular-nums sm:text-6xl">{parts[i]}%</span>
                  <span className="text-sm text-foreground/80">{count(tallies[i].done, "whole line")}, {count(tallies[i].wrong, "wrong key")}</span>
                </li>
              ))}
            </ul>
            {!here && <p className="mt-3 text-sm text-foreground/80">“{track.title}” by {track.artist}</p>}
          </div>
        ) : over ? (
          <div role="status" className="type-result">
            <p className="text-6xl font-bold tabular-nums tracking-tight sm:text-7xl">{part}%</p>
            <p className="mt-2 text-xl font-semibold">{verdict(part)}</p>
            {!here && <p className="mt-1 text-sm text-foreground/80">“{track.title}” by {track.artist}</p>}
            <p className="mt-1 text-sm text-foreground/80">
              {count(game.done, "whole line")} of {lines.length}, {game.bestStreak} in a row. {accuracy(game)}% of your keys were right.
            </p>
            {best && <p className="mt-1 text-sm text-foreground/80">{best.isNew ? "That's your best for this song." : `Your best for this song is ${best.part}%.`}</p>}
          </div>
        ) : waits ? <p role="status" className="text-lg font-medium text-foreground/80">Writing the lyrics in Latin letters</p> : line && (
          <>
            {original && original.length > 0 && original.join("") !== line.chars.join("") && (
              <p className="type-original" data-ahead={ahead || undefined}><span>{original.slice(0, lit).join("")}</span>{original.slice(lit).join("")}</p>
            )}
            <p className="type-line" data-ahead={ahead || undefined} key={game.line}>
              <span className="type-behind">{line.chars.slice(0, behind).join("")}</span>
              <span className="type-due" key={game.wrong} data-wrong={game.wrong > 0 || undefined}>{line.chars[behind]}</span>
              <span>{line.chars.slice(behind + 1).join("")}</span>
            </p>
            <TypeBunnies clean={game.clean} hits={game.hits} part={behind / line.chars.length} />
            <span aria-hidden className="type-time"><span ref={bar} /></span>
            <p aria-hidden className="type-next" data-side={two ? sideOf(game.line + 1) : undefined}>{lines[game.line + 1]?.chars.join("") ?? ""}</p>
            {/* Over the lines, so a click or tap anywhere brings the keyboard back */}
            <input
              ref={input}
              autoFocus
              type="text"
              aria-label={`Type: ${line.chars.join("")}`}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              className="absolute inset-0 h-full w-full cursor-text text-base opacity-0"
              onInput={onInput}
              onCompositionEnd={(e) => read(e.currentTarget)}
              onKeyDown={(e) => e.key !== "Escape" && !e.ctrlKey && !e.metaKey && e.stopPropagation()}
            />
          </>
        )}
      </div>

      <section aria-label="Typing game" className="play-tray mx-auto mb-4 w-[calc(100%-2.5rem)] max-w-[59rem]">
        <div className="flex min-h-9 flex-wrap items-center gap-x-5 gap-y-2 px-1 text-sm">
          {over ? null : isPlaying && two ? (
            <p className="min-w-0 flex-1 basis-44">{ahead ? `${SIDES[side]}, wait for the singer.` : game.hits === 0 ? "One keyboard, and the lines take turns. Left begins." : `${SIDES[side]} types.`}</p>
          ) : isPlaying ? (
            <>
              <p className="tabular-nums"><b>{part}%</b> typed</p>
              <p className="tabular-nums"><b>{game.streak}</b> in a row</p>
              <p className="min-w-0 flex-1 basis-44 text-foreground/75">{ahead ? "You're ahead. Wait for the singer." : game.hits === 0 ? "Type the line. Space skips a word." : ""}</p>
            </>
          ) : (
            <p className="flex items-center gap-2"><Pause className="h-4 w-4" /> Paused. The song has to play for this.</p>
          )}
          <div className="ml-auto flex flex-wrap gap-1.5">
            {!over && <Button size="sm" variant={two ? "secondary" : "ghost"} aria-pressed={two} title="Two people on one keyboard take turns with the lines" className="rounded-full" onClick={() => setTwo(!two)}><Users /> Two people</Button>}
            {otherScript && !over && <Button size="sm" variant={latin ? "secondary" : "ghost"} aria-pressed={latin} title="Type how the words sound, without another keyboard" className="rounded-full" onClick={changeLetters}><Languages /> Latin letters</Button>}
            {(here || own.current) && <Button ref={againButton} size="sm" variant={over ? "default" : "ghost"} className="rounded-full" onClick={() => void again()}><RotateCcw /> {over ? "Play again" : "Start over"}</Button>}
            <Button size="sm" variant="ghost" className="rounded-full" onClick={onEnd}><X /> Done</Button>
          </div>
        </div>
      </section>
    </div>
  );
}
