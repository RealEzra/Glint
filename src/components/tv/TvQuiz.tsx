import { type MutableRefObject, useEffect, useRef, useState } from "react";
import { AudioLines, BarChart3, CalendarDays, Check, Disc3, type LucideIcon, Loader2, MessageSquareQuote, Play, SkipForward, X } from "lucide-react";
import { tintStyle } from "@/components/foryou/tint";
import { QrCode } from "@/components/shared/QrCode";
import { followQuiz, LETTERS, ranking, useQuizCover, useQuizStore, useSecondsLeft } from "@/lib/companion/quiz";
import { playerColor } from "@/lib/quiz/colors";
import { countsDouble, MOST_PLAYERS, PARTY_GAMES, PARTY_QUESTIONS, type PartyGame, QUESTION_MS, type QuizPlayerView, type QuizView } from "@/lib/quiz/party";

const ICONS: Record<PartyGame, LucideIcon> = { cover: Disc3, sound: AudioLines, finish: MessageSquareQuote, first: CalendarDays, plays: BarChart3 };
const TINTS = { cover: "teal", sound: "orange", finish: "rose", first: "blue", plays: "violet" } as const;

/** How much of the picture's size it's blurred by. It gets clearer in steps, which slow devices can keep up with. */
const BLUR = [0.14, 0.11, 0.085, 0.065, 0.048, 0.034, 0.022, 0.013];
/** Nobody is there, and the same picture would burn into the screen. */
const CLOSES_AFTER_MS = 10 * 60_000;
const ASK_AGAIN_MS = 5000;

const blurAt = (secondsLeft: number) => {
  const gone = 1 - (secondsLeft * 1000) / QUESTION_MS;
  return BLUR[Math.max(0, Math.min(BLUR.length - 1, Math.floor(gone * BLUR.length)))];
};

function Picture({ view, seconds }: { view: QuizView; seconds: number }) {
  const cover = useQuizCover(view);
  const over = view.phase === "answer";
  const Icon = over ? Disc3 : ICONS[view.game];
  if (view.lines.length > 0 && !over) {
    return <div className="tv-quiz-picture tv-quiz-lines">{view.lines.map((line, i) => <p key={i}>{line}</p>)}</div>;
  }
  return (
    <div className="tv-quiz-picture">
      {cover ? (
        <img src={cover} alt="" style={over ? undefined : { filter: `blur(calc(var(--size) * ${blurAt(seconds)}))`, transform: "scale(1.25)" }} />
      ) : (
        <Icon aria-hidden />
      )}
    </div>
  );
}

function Player({ player, over, place }: { player: QuizPlayerView; over: boolean; place?: number }) {
  return (
    <li className="tv-quiz-player" data-away={player.away}>
      <span aria-hidden className="tv-quiz-dot" style={{ background: playerColor(player.color) }}>
        {place ?? (over && player.picked !== null ? LETTERS[player.picked] : player.answered && !over ? <Check /> : [...player.name][0]?.toUpperCase())}
      </span>
      <span className="min-w-0 flex-1 truncate">{player.name}</span>
      {over && player.gained > 0 && <span className="tv-quiz-gain">+{player.gained}</span>}
      <span className="tabular-nums">{player.score}</span>
    </li>
  );
}

function Lobby({ view, phones }: { view: QuizView; phones?: string }) {
  const { act, busy } = useQuizStore.getState();
  const problem = useQuizStore((s) => s.error) || view.problem;
  const ready = view.players.length > 0;
  return (
    <>
      <div className="tv-quiz-main">
        {phones && <div className="tv-quiz-code"><QrCode value={phones} label="Code that opens the game on a phone" className="h-full w-full" /></div>}
        <div className="min-w-0 flex-1">
          <h2 className="tv-quiz-title">Guess the song</h2>
          <p className="tv-quiz-text">{phones ? "Scan the code to play with your phone." : "Open Glint on your phones and tap Guess the song."} Up to {MOST_PLAYERS} people can play. The faster you are, the more points you get.</p>
          <p className="tv-quiz-text opacity-75">New phones ask for a code first. It's on your computer, in Settings &gt; Phones and TVs.</p>
          {ready ? (
            <ul className="tv-quiz-players mt-[1em]" aria-label="Players">{view.players.map((p) => <Player key={p.color} player={p} over={false} />)}</ul>
          ) : (
            <p role="status" className="tv-quiz-text mt-[1em] font-semibold">Waiting for the first player…</p>
          )}
          {problem && <p role="alert" className="tv-quiz-text mt-[1em] font-semibold">{problem}</p>}
        </div>
      </div>
      <div data-tv-row role="group" aria-label="Game">
        {PARTY_GAMES.map(({ id, label }) => {
          const Icon = ICONS[id];
          return <button key={id} type="button" aria-pressed={view.game === id} onClick={() => void act({ type: "open", game: id })}><Icon /> {label}</button>;
        })}
      </div>
      <div data-tv-row>
        <button type="button" data-main aria-disabled={!ready} onClick={() => ready && !busy && void act({ type: "start" })}><Play /> Start</button>
      </div>
    </>
  );
}

function Question({ view }: { view: QuizView }) {
  const seconds = useSecondsLeft();
  const { act } = useQuizStore.getState();
  const over = view.phase === "answer";
  return (
    <>
      <div className="tv-quiz-main">
        <Picture view={view} seconds={seconds} />
        <div className="flex min-w-0 flex-1 flex-col gap-[1em]">
          <div className="flex items-baseline justify-between gap-[1em]">
            <h2 className="tv-quiz-title">{PARTY_QUESTIONS[view.game]}</h2>
            <span className="tv-quiz-seconds" aria-hidden>{over ? "" : seconds}</span>
          </div>
          <div aria-hidden className="tv-track"><div style={{ transform: `scaleX(${over ? 0 : (seconds * 1000) / QUESTION_MS})` }} /></div>
          <ol className="tv-quiz-choices">
            {view.choices.map((choice, i) => (
              <li key={i} data-result={over ? (view.right === i ? "right" : "other") : undefined}>
                <span aria-hidden className="tv-quiz-letter">{over && view.right === i ? <Check /> : LETTERS[i]}</span>
                <span className="min-w-0">
                  <span className="tv-clamp font-semibold">{choice.label}</span>
                  <span className="block truncate text-[0.8em] opacity-80">{choice.detail}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <ul className="tv-quiz-players" aria-label="Players">{view.players.map((p) => <Player key={p.color} player={p} over={over} />)}</ul>
      <div data-tv-row className="items-center">
        <span className="tv-quiz-text mt-0! mr-[1em]">{countsDouble(view) ? "Last round, double points" : `${view.round} of ${view.rounds}`}</span>
        <button type="button" data-main onClick={() => void act({ type: "next" })}>{over ? <><SkipForward /> Next</> : "Show the answer"}</button>
      </div>
    </>
  );
}

function End({ view, onDone }: { view: QuizView; onDone: () => void }) {
  const { act } = useQuizStore.getState();
  const problem = useQuizStore((s) => s.error);
  const places = ranking(view);
  const best = places.filter((p) => p.place === 1);
  const names = best.map((p) => p.player.name);
  return (
    <>
      <div className="tv-quiz-main justify-center">
        <div className="tv-quiz-end">
          <h2 className="tv-quiz-title text-center">
            {!best[0] ? "That was the last one" : best[0].player.score === 0 ? "Nobody got one this time" : places.length === 1 ? `Well played, ${names[0]}` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} share first place` : `${names[0]} wins`}
          </h2>
          <ol aria-label="Results">{places.map(({ player, place }) => <Player key={player.color} player={player} over={false} place={place} />)}</ol>
          {problem && <p role="alert" className="tv-quiz-text text-center">{problem}</p>}
        </div>
      </div>
      <div data-tv-row>
        <button type="button" data-main onClick={() => void act({ type: "start" })}><Play /> Play again</button>
        <button type="button" onClick={() => void act({ type: "open", game: view.game })}><Disc3 /> Another game</button>
        <button type="button" onClick={onDone}><X /> Done</button>
      </div>
    </>
  );
}

/** Guess the song, for everyone in the room: questions here, answers on phones. `mayLeave` lets Back ask once more while a game runs. */
export function TvQuiz({ phones, mayLeave, onDone }: { phones?: string; mayLeave: MutableRefObject<() => boolean>; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const { view, known, error, act } = useQuizStore();
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const stop = followQuiz({ screen: true, playing: true });
    return () => {
      void useQuizStore.getState().act({ type: "close" });
      stop();
    };
  }, []);
  // Another TV may show a game already
  const opened = useRef(false);
  useEffect(() => {
    if (!known || opened.current) return;
    opened.current = true;
    if (!view) void act({ type: "open", game: "cover" });
  }, [known, view, act]);

  const phase = view?.phase;
  const running = phase === "question" || phase === "answer" || phase === "loading";
  const asked = useRef(false);
  mayLeave.current = () => {
    if (!running || asked.current) return true;
    asked.current = true;
    setLeaving(true);
    return false;
  };
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => {
      asked.current = false;
      setLeaving(false);
    }, ASK_AGAIN_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  // The button from before may be gone, and the remote needs a place to go on from
  useEffect(() => root.current?.querySelector<HTMLElement>("[data-main]")?.focus({ preventScroll: true }), [phase]);
  const done = useRef(onDone);
  done.current = onDone;
  const players = view?.players.length;
  const round = view?.round;
  useEffect(() => {
    const timer = window.setTimeout(() => done.current(), CLOSES_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [phase, round, players]);

  return (
    <div ref={root} role="dialog" aria-label="Guess the song" className="tv-quiz" style={tintStyle(null, view ? TINTS[view.game] : "teal")} onClick={(e) => e.stopPropagation()}>
      {!view || phase === "loading" ? (
        <div className="tv-quiz-main flex-col justify-center gap-[1em]" role="status">
          {error && !view ? <p className="tv-quiz-text">{error}</p> : <><Loader2 className="h-[3em] w-[3em] animate-spin" /><p className="tv-quiz-text">{view ? "Picking songs…" : "Getting ready…"}</p></>}
        </div>
      ) : phase === "lobby" ? (
        <Lobby view={view} phones={phones} />
      ) : phase === "end" ? (
        <End view={view} onDone={onDone} />
      ) : (
        <Question view={view} />
      )}
      {leaving && running && <p role="alert" className="tv-quiz-leave">Press Back again to end the game</p>}
    </div>
  );
}
