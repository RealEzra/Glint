import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BarChart3, CalendarDays, Check, Flame, Keyboard, Loader2, Play, Plus, Trophy, Volume2, X } from "lucide-react";
import { SuggestBox } from "@/components/foryou/SuggestBox";
import { useTint } from "@/components/foryou/tint";
import { LocalCover } from "@/components/library/LocalCover";
import { useTrackFinder } from "@/components/library/useLibrary";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { type Answer, allAnswers, askedKey, hasHints, HINTS, MIN_ROUNDS, pointsFor, type QuizMode, ROUNDS, sameAnswer, SNIPPETS, suggest, verdict } from "@/lib/foryou/quiz";
import { lyricsKey, prepareRounds, type QuizRound, rightAnswer } from "@/lib/foryou/quizRounds";
import { dueNow } from "@/lib/foryou/quizMissed";
import { SnippetPlayer, type SnippetState } from "@/lib/foryou/snippetPlayer";
import { countPlays } from "@/lib/local/smartPlaylists";
import type { LocalTrack } from "@/lib/local/types";
import type { LyricsResult } from "@/lib/lyrics/lrclib";
import { linesOf, loadWords } from "@/lib/lyrics/wordStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useForYouStore } from "@/store/forYouStore";
import { usePlayerStore } from "@/store/playerStore";
import { useSongLyricsStore } from "@/store/songLyricsStore";

const BLUR_PX = [34, 21, 12, 6];

interface Played {
  round: QuizRound;
  right: boolean;
  points: number;
}

/** What the answer is called once it's known. */
function describe(round: QuizRound, mode: QuizMode): { label: string; detail: string } {
  const { label, detail, fact } = rightAnswer(round, mode);
  if (mode === "finish") return { label: `“${label}”`, detail: `${round.track.title} · ${round.track.artist}` };
  if (mode === "since") return { label: round.track.title, detail: `${round.track.artist} · First played ${fact}` };
  return { label, detail: [detail, fact].filter(Boolean).join(" · ") };
}

const QUESTIONS = { first: "Which of these came out first?", plays: "Which of these did you play the most?" };

/** The part of the game that's asked about: a button to hear, words, or a blurred picture. */
function Clue({ mode, round, hints, over, snippet, onListen }: {
  mode: QuizMode; round: QuizRound; hints: number; over: boolean; snippet: SnippetState; onListen: () => void;
}) {
  if (mode === "sound") {
    return (
      <div className="flex flex-col items-center gap-3">
        <button type="button" data-first onClick={onListen} disabled={snippet === "loading"} aria-label={`Listen for ${SNIPPETS[hints]} ${SNIPPETS[hints] === 1 ? "second" : "seconds"}`} className="fy-listen">
          {snippet === "playing" && (
            <svg aria-hidden viewBox="0 0 100 100" className="fy-listen-ring" style={{ animationDuration: `${SNIPPETS[hints]}s` }}><circle cx="50" cy="50" r="47" pathLength="1" /></svg>
          )}
          {snippet === "loading" ? <Loader2 className="h-10 w-10 animate-spin" /> : snippet === "playing" ? <Volume2 className="h-10 w-10" /> : <Play className="ml-1 h-10 w-10 fill-current" />}
        </button>
        {/* How much can be heard */}
        <div aria-hidden className="flex w-52 gap-1">
          {SNIPPETS.map((s, i) => <span key={s} className="h-1.5 rounded-full bg-white" style={{ flex: Math.sqrt(s), opacity: i <= hints ? 0.95 : 0.25 }} />)}
        </div>
        <p className="text-sm opacity-90">{SNIPPETS[hints]} {SNIPPETS[hints] === 1 ? "second" : "seconds"}</p>
      </div>
    );
  }
  if (mode === "first" || mode === "plays") {
    const Icon = mode === "first" ? CalendarDays : BarChart3;
    return (
      <div className="flex flex-col items-center gap-5 text-center">
        <Icon aria-hidden className="h-16 w-16 opacity-90" strokeWidth={1.5} />
        <p className="text-balance text-2xl font-bold leading-snug sm:text-3xl">{QUESTIONS[mode]}</p>
      </div>
    );
  }
  if (mode === "since") {
    return (
      <div className="flex w-full max-w-lg flex-col items-center gap-4 text-center">
        <LocalCover track={round.track} className="h-36 w-36 rounded-2xl text-4xl shadow-xl sm:h-44 sm:w-44" />
        <div className="w-full">
          <p className="truncate text-xl font-bold">{round.track.title}</p>
          <p className="truncate text-sm opacity-85">{round.track.artist}</p>
        </div>
        <p className="text-balance text-lg font-semibold">When did you first hear this?</p>
      </div>
    );
  }
  if (mode === "finish") {
    return (
      <div className="w-full max-w-lg space-y-2 text-center text-lg font-semibold leading-snug sm:text-xl">
        {round.lines!.map((line, i) => <p key={i} className="fy-line">{line}</p>)}
        <p className="pt-1 text-sm font-medium opacity-85">{over ? "And then…" : "What comes next?"}</p>
      </div>
    );
  }
  if (mode === "lyrics") {
    return (
      <ol aria-label="Lyrics" aria-live="polite" className="w-full max-w-lg space-y-2 text-center text-lg font-semibold leading-snug sm:text-xl">
        {round.lines!.map((line, i) =>
          i <= hints || over
            ? <li key={i} className="fy-line">{line}</li>
            : <li key={i} aria-hidden className="mx-auto h-[1.3em] rounded-lg bg-white/14" style={{ width: `${55 + ((i * 37) % 30)}%` }} />
        )}
      </ol>
    );
  }
  return (
    <div role="img" aria-label={over ? "The cover" : "A blurred cover"} className="h-52 w-52 overflow-hidden rounded-2xl shadow-xl sm:h-60 sm:w-60">
      <img src={round.cover} alt="" className="h-full w-full object-cover" style={over ? undefined : { filter: `blur(${BLUR_PX[hints]}px)`, transform: "scale(1.25)" }} />
    </div>
  );
}

const HINT_NAMES: Partial<Record<QuizMode, string>> = { sound: "Hear more", lyrics: "Another line", cover: "Less blur" };

/** One question. Mounted anew for each round. */
function Round({ mode, round, streak, typing, answers, snippet, listen, last, onAnswer, onNext }: {
  mode: QuizMode; round: QuizRound; streak: number; typing: boolean; answers: () => ReturnType<typeof allAnswers>;
  snippet: SnippetState; listen: (seconds: number) => void; last: boolean;
  onAnswer: (right: boolean, points: number) => void; onNext: () => void;
}) {
  const [hints, setHints] = useState(0);
  const [result, setResult] = useState<{ picked: string | null; points: number } | null>(null);
  const [missed, setMissed] = useState<string | null>(null);
  const answer = rightAnswer(round, mode);
  const told = describe(round, mode);
  const box = useRef<HTMLDivElement>(null);
  const over = result !== null;
  const right = result?.picked === answer.key;

  const finish = (picked: string | null) => {
    if (over) return;
    const points = picked === answer.key ? pointsFor(hints, streak, typing) : 0;
    setResult({ picked, points });
    onAnswer(picked === answer.key, points);
  };
  const more = () => {
    if (over || hints >= HINTS - 1) return;
    setHints(hints + 1);
    if (mode === "sound") listen(SNIPPETS[hints + 1]);
  };
  const guess = (typed: Answer) => {
    // A wrong name costs a hint, and the round goes on while there are any left
    const fits = sameAnswer(typed, answer);
    if (fits || hints >= HINTS - 1) return finish(fits ? answer.key : typed.key);
    setMissed(typed.label);
    more();
  };

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing || over) return;
      const choice = round.choices[Number(e.key) - 1];
      if (!choice) return;
      e.preventDefault();
      finish(choice.key);
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    // Before the app's own keys
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);
  useEffect(() => {
    if (over) box.current?.querySelector<HTMLElement>("[data-next]")?.focus();
  }, [over]);

  return (
    <div ref={box} className="flex flex-1 flex-col gap-5">
      <div className="flex min-h-64 flex-1 flex-col items-center justify-center">
        <Clue mode={mode} round={round} hints={hints} over={over} snippet={snippet} onListen={() => listen(SNIPPETS[hints])} />
      </div>

      {over ? (
        <div className="fy-reveal flex items-center gap-3 rounded-2xl bg-white/14 p-3">
          {mode !== "cover" && <LocalCover track={round.track} className="h-16 w-16 rounded-xl" />}
          <div role="status" className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              {right ? <Check aria-hidden className="h-4 w-4" /> : <X aria-hidden className="h-4 w-4" />}
              {right ? `Right! ${result.points} points` : mode === "since" ? "Not this time" : result.picked ? "Not this time. It was" : "It was"}
            </p>
            <p className="truncate font-bold">{told.label}</p>
            <p className="truncate text-sm opacity-85">{told.detail}</p>
            {round.again && <p className="text-xs opacity-85">{right ? "You missed this one last time." : "You missed this one before. It comes back in a few days."}</p>}
          </div>
          <button type="button" data-next className="fy-button" onClick={onNext}>{last ? "See result" : "Next"} <ArrowRight /></button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {hasHints(mode) && hints < HINTS - 1 && <button type="button" className="fy-button-soft" onClick={more}><Plus /> {HINT_NAMES[mode]}</button>}
          <button type="button" className="fy-button-soft" onClick={() => finish(null)}>I don't know</button>
        </div>
      )}

      {typing ? (
        !over && (
          <div className="min-h-44">
            <SuggestBox
              inputClass="fy-field h-11 text-base"
              label={mode === "cover" ? "Name of the album" : "Name of the song"}
              placeholder={mode === "cover" ? "Type the album or artist" : "Type the song or artist"}
              find={(typed) => suggest(answers(), typed, 4)}
              onPick={guess}
            />
            <p role="status" className="px-1 pt-1 text-sm opacity-90">{missed && `Not “${missed}”. Here's another hint.`}</p>
          </div>
        )
      ) : (
        <ol className="grid gap-2 sm:grid-cols-2">
          {round.choices.map((choice, i) => (
            <li key={choice.key} className="min-w-0">
              <button
                type="button"
                disabled={over}
                onClick={() => finish(choice.key)}
                aria-keyshortcuts={String(i + 1)}
                data-result={over ? (choice.key === answer.key ? "right" : choice.key === result.picked ? "wrong" : "other") : undefined}
                className="fy-answer"
              >
                <span aria-hidden className="fy-answer-key">{over && choice.key === answer.key ? <Check /> : over && choice.key === result.picked ? <X /> : i + 1}</span>
                <span className="min-w-0 text-left">
                  <span className={mode === "finish" ? "line-clamp-2 text-sm font-semibold" : "block truncate text-sm font-semibold"}>{choice.label}</span>
                  {mode !== "finish" && <span className="block truncate text-xs opacity-80">{[over && choice.fact, choice.detail].filter(Boolean).join(" · ")}</span>}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Result({ mode, played, onAgain, onClose }: { mode: QuizMode; played: Played[]; onAgain: () => void; onClose: () => void }) {
  const points = played.reduce((sum, p) => sum + p.points, 0);
  const right = played.filter((p) => p.right).length;
  const [before] = useState(() => useForYouStore.getState().best[mode]?.points ?? 0);
  const isBest = points > before;
  useEffect(() => {
    useForYouStore.getState().finishQuiz(mode, { points, right, rounds: played.length });
  }, [mode, points, right, played.length]);

  return (
    <div className="flex flex-1 flex-col gap-5">
      <div className="space-y-1 pt-4 text-center">
        {isBest && <p className="inline-flex items-center gap-1.5 rounded-full bg-white/18 px-3 py-1 text-sm font-semibold"><Trophy className="h-4 w-4" /> New best score</p>}
        <p className="text-6xl font-extrabold tabular-nums tracking-tight">{points.toLocaleString()}</p>
        <p className="font-medium">{right} of {played.length} right</p>
        <p className="text-sm opacity-85">{verdict(right, played.length)}{!isBest && ` Your best is ${before.toLocaleString()} points.`}</p>
      </div>
      <ul className="grid gap-1 sm:grid-cols-2">
        {played.map(({ round, right: ok, points: got }) => {
          const { label, detail } = describe(round, mode);
          return (
            <li key={`${round.track.path} ${label}`} className="flex min-w-0 items-center gap-2.5 rounded-xl bg-white/10 p-2">
              <LocalCover track={round.track} className="h-10 w-10 rounded-lg" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{label}</p>
                <p className="truncate text-xs opacity-80">{detail}</p>
              </div>
              <span className="flex shrink-0 items-center gap-1 pr-1 text-xs font-semibold tabular-nums">
                {ok ? <><span className="sr-only">Right, </span>+{got}</> : <X aria-label="Wrong" className="h-4 w-4 opacity-75" />}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="mt-auto flex flex-wrap justify-center gap-2">
        <button type="button" className="fy-button-soft" onClick={onClose}>Done</button>
        <button type="button" autoFocus className="fy-button" onClick={onAgain}><Play className="fill-current" /> Play again</button>
      </div>
    </div>
  );
}

const NO_WORDS = {
  title: "Not enough songs with lyrics",
  text: "Glint uses lyrics in your music files, in .lrc files, and ones you've looked at lately. Open the lyrics of a few more songs, then try again.",
};
const TOO_FEW: Record<QuizMode, { title: string; text: string }> = {
  lyrics: NO_WORDS,
  finish: NO_WORDS,
  cover: { title: "Not enough albums with covers", text: "This game needs a few different albums with cover art." },
  sound: { title: "Not enough songs to play", text: "Glint couldn't open enough songs. Check that your music folder or server can be reached." },
  first: { title: "Not enough songs with a year", text: "This game needs songs by different artists whose files say when they came out." },
  since: { title: "Not enough history yet", text: "This game needs half a year of listening history, and songs that you found in that time." },
  plays: { title: "Not enough plays yet", text: "Listen for a while longer. This game needs songs that you've played often, and some that you haven't." },
};

/** A whole game. Mount it only while it's open, and anew for each game. */
function Game({ mode, tracks, onAgain, onClose }: { mode: QuizMode; tracks: LocalTrack[]; onAgain: () => void; onClose: () => void }) {
  const queryClient = useQueryClient();
  const finder = useTrackFinder();
  const [rounds, setRounds] = useState<QuizRound[] | null>(null);
  const [found, setFound] = useState(0);
  const [index, setIndex] = useState(0);
  const [played, setPlayed] = useState<Played[]>([]);
  const [typing, setTyping] = useState(false);
  const [snippet, setSnippet] = useState<SnippetState>("loading");
  const player = useRef<SnippetPlayer | null>(null);
  const [start] = useState(() => ({ tracks, finder, queryClient }));

  // The songs are picked once, so the library may change meanwhile
  useEffect(() => {
    let gone = false;
    const seenLyrics = new Map<string, LyricsResult>();
    if (mode === "lyrics" || mode === "finish") {
      for (const [key, data] of start.queryClient.getQueriesData<LyricsResult | null>({ queryKey: ["lyrics"] })) {
        if (data) seenLyrics.set(lyricsKey(String(key[2] ?? ""), String(key[3] ?? "")), data);
      }
    }
    const history = useExtrasStore.getState().listeningHistory;
    const counts = countPlays(history, start.finder);
    const now = Date.now();
    void loadWords().then(() => prepareRounds(
      mode,
      {
        tracks: start.tracks,
        plays: (t) => counts.get(t.path)?.plays ?? 0,
        songLyrics: useSongLyricsStore.getState().songs,
        seenLyrics,
        knownWords: linesOf,
        first: { at: (t) => counts.get(t.path)?.first, since: history.reduce((first, p) => Math.min(first, p.playedAt), now), now },
        again: dueNow(useForYouStore.getState().missed, mode, now),
        playing: usePlayerStore.getState().track,
      },
      Math.random,
      (n) => !gone && setFound(n),
      () => gone
    )).then((ready) => !gone && setRounds(ready));
    return () => {
      gone = true;
    };
  }, [mode, start]);

  const round = rounds?.[index];
  const total = Math.min(ROUNDS, rounds?.length ?? 0);

  useEffect(() => {
    if (mode !== "sound") return;
    const snippets = new SnippetPlayer(setSnippet);
    player.current = snippets;
    // Two songs at once would be a mess
    const stop = usePlayerStore.subscribe((s, before) => s.isPlaying && !before.isPlaying && snippets.stop());
    return () => {
      stop();
      snippets.close();
      player.current = null;
    };
  }, [mode]);
  useEffect(() => {
    if (!round || round.at === undefined) return;
    player.current?.open(round.track, round.at);
    player.current?.play(SNIPPETS[0]);
  }, [round]);

  // A song that can't be opened makes room for a spare one
  const failed = snippet === "failed" && !played[index];
  useEffect(() => {
    if (!failed || !rounds) return;
    setSnippet("loading");
    setRounds(rounds.filter((_, i) => i !== index));
  }, [failed, rounds, index]);

  const answers = useRef<ReturnType<typeof allAnswers> | null>(null);
  const getAnswers = () => (answers.current ??= allAnswers(start.tracks, mode));
  let streak = 0;
  for (const p of played) streak = p.right ? streak + 1 : 0;
  const points = played.reduce((sum, p) => sum + p.points, 0);
  const over = played.length > index;

  if (!rounds) {
    return (
      <div role="status" className="flex flex-1 flex-col items-center justify-center gap-3 py-24">
        <Loader2 className="h-8 w-8 animate-spin" />
        <p className="text-sm">{mode === "lyrics" || mode === "finish" ? `Looking for songs with lyrics${found > 0 ? `: ${found} so far` : ""}` : "Picking songs"}</p>
      </div>
    );
  }
  if (total < MIN_ROUNDS && played.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
        <p className="text-lg font-bold">{TOO_FEW[mode].title}</p>
        <p className="max-w-sm text-sm opacity-90">{TOO_FEW[mode].text}</p>
        <button type="button" className="fy-button" onClick={onClose}>OK</button>
      </div>
    );
  }
  if (!round || index >= total) return <Result mode={mode} played={played} onAgain={onAgain} onClose={onClose} />;

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pr-9 text-sm">
        <div role="progressbar" aria-label="Round" aria-valuemin={1} aria-valuemax={total} aria-valuenow={index + 1} aria-valuetext={`Round ${index + 1} of ${total}`} className="flex gap-1.5">
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className="fy-step" data-state={played[i] ? (played[i].right ? "right" : "wrong") : i === index ? "now" : undefined} />
          ))}
        </div>
        <span className="font-semibold tabular-nums">{points.toLocaleString()} points</span>
        {streak > 1 && <span className="flex items-center gap-1 font-semibold"><Flame aria-hidden className="h-4 w-4" /> {streak} in a row</span>}
        {hasHints(mode) && <button type="button" aria-pressed={typing} disabled={over} onClick={() => setTyping(!typing)} title="Typing the name counts double" className="fy-chip ml-auto">
          <Keyboard /> <span>Type it<span className="max-sm:sr-only"> for double points</span></span>
        </button>}
      </div>
      <Round
        key={`${index} ${round.track.path}`}
        mode={mode}
        round={round}
        streak={streak}
        typing={typing}
        answers={getAnswers}
        snippet={snippet}
        listen={(seconds) => player.current?.play(seconds)}
        last={index === total - 1}
        onAnswer={(right, got) => {
          setPlayed([...played, { round, right, points: got }]);
          // Those ask about four songs at once
          if (mode !== "first" && mode !== "plays") useForYouStore.getState().noteAnswer(mode, askedKey(round.track, mode), right);
        }}
        onNext={() => {
          player.current?.stop();
          setIndex(index + 1);
        }}
      />
    </>
  );
}

const TITLES: Record<QuizMode, string> = { sound: "Guess the song", lyrics: "Guess from the lyrics", cover: "Guess the album", finish: "Finish the lyric", first: "Which came first?", plays: "Which did you play more?", since: "When did it start?" };
const SPARE_TINT = { sound: "orange", lyrics: "violet", cover: "teal", finish: "rose", first: "blue", plays: "violet", since: "orange" } as const;

export function QuizDialog({ mode, tracks, onClose }: { mode: QuizMode; tracks: LocalTrack[]; onClose: () => void }) {
  const [game, setGame] = useState(0);
  const opener = useRef<HTMLElement | null>(null);
  // Its own colors, since a cover's would give the answer away
  const tint = useTint(null, SPARE_TINT[mode]);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="fy-card fy-game flex max-w-2xl outline-none flex-col gap-4 border-0 max-sm:min-h-[calc(100dvh-3rem)] sm:min-h-[38rem]"
        style={tint}
        // The game itself, so keys go to it and not to the page behind. On the Close button, Space would end it.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          opener.current = document.activeElement as HTMLElement | null;
          (e.currentTarget as HTMLElement).focus();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          opener.current?.focus();
        }}
        // Keys that control the player elsewhere shouldn't here. Escape still closes the game.
        onKeyDown={(e) => !e.ctrlKey && !e.metaKey && e.stopPropagation()}
      >
        <DialogTitle className="sr-only">{TITLES[mode]}</DialogTitle>
        <DialogDescription className="sr-only">Ten rounds. Keys 1 to 4 pick an answer.</DialogDescription>
        <Game key={game} mode={mode} tracks={tracks} onAgain={() => setGame(game + 1)} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}
