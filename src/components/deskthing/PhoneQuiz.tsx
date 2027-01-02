import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Check, Loader2, Play, Trophy, X } from "lucide-react";
import { PhoneDialog } from "@/components/deskthing/PhoneDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useKeepAwake } from "@/hooks/useKeepAwake";
import { followQuiz, LETTERS, ranking, useQuizStore, useSecondsLeft } from "@/lib/companion/quiz";
import { keep } from "@/lib/keep";
import { playerColor } from "@/lib/quiz/colors";
import { countsDouble, NAME_LENGTH, PARTY_QUESTIONS, type QuizView } from "@/lib/quiz/party";
import { isTauriRuntime } from "@/lib/runtime";
import { cn } from "@/lib/utils";

const NAME_KEY = "glint_quiz_name";

function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export const Dot = ({ color, children }: { color: number; children: string | number }) => (
  <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white" style={{ background: playerColor(color) }}>{children}</span>
);

function Players({ view, places }: { view: QuizView; places: boolean }) {
  return (
    <ol className="space-y-2" aria-label={places ? "Results" : "Players"}>
      {(places ? ranking(view) : view.players.map((player, index) => ({ player, index, place: 0 }))).map(({ player, index, place }) => (
        <li key={player.color} className={cn("flex items-center gap-3 rounded-2xl border bg-card/60 px-3 py-2", index === view.you && "border-primary/60")}>
          <Dot color={player.color}>{places ? place : [...player.name][0]?.toUpperCase() ?? ""}</Dot>
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{player.name}{index === view.you && <span className="font-normal text-muted-foreground"> (you)</span>}</span>
          {places && <span className="text-sm font-semibold tabular-nums">{player.score}</span>}
        </li>
      ))}
    </ol>
  );
}

/** The name is the same for the quiz and for karaoke, and stays on the phone. */
export function NameForm({ button, busy, onName }: { button: string; busy: boolean; onName: (name: string) => void }) {
  const [name, setName] = useState(savedName);
  const join = (e: FormEvent) => {
    e.preventDefault();
    keep(NAME_KEY, name.trim() || null);
    onName(name);
  };
  return (
    <form onSubmit={join} className="space-y-3 pt-4">
      <label htmlFor="quiz-name" className="block text-sm font-medium">Your name</label>
      <Input id="quiz-name" value={name} maxLength={NAME_LENGTH} autoComplete="off" enterKeyHint="go" placeholder="Shown on the TV" className="h-12 rounded-xl text-base" onChange={(e) => setName(e.target.value)} />
      <Button type="submit" size="lg" className="h-12 w-full rounded-full text-base" disabled={busy || !name.trim()}>{button}</Button>
    </form>
  );
}

function Answers({ view }: { view: QuizView }) {
  const { act } = useQuizStore.getState();
  const seconds = useSecondsLeft();
  const over = view.phase === "answer";
  // Shown at once, since the computer needs a moment to say so
  const [tapped, setTapped] = useState<number | null>(null);
  const failed = useQuizStore((s) => s.error);
  useEffect(() => {
    if (failed) setTapped(null);
  }, [failed]);
  const chosen = view.yourChoice ?? (over ? null : tapped);
  const me = view.you === null ? null : view.players[view.you];
  const right = over && chosen !== null && chosen === view.right;
  return (
    <>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">{countsDouble(view) ? "Last round, double points" : `${view.round} of ${view.rounds}`}</span>
        <span className="font-semibold tabular-nums">{me?.score ?? 0} points</span>
      </div>
      <p role="status" className="min-h-14 text-center text-lg font-bold">
        {!over ? (chosen === null ? (view.game === "cover" ? "Which album is on the TV?" : PARTY_QUESTIONS[view.game]) : "Waiting for the others…") : right ? `Right! +${me?.gained ?? 0}` : chosen === null ? "Too late this time" : "Not this time"}
        {!over && <span aria-hidden className="block text-sm font-normal text-muted-foreground tabular-nums">{seconds} s</span>}
      </p>
      <ol className="space-y-2.5">
        {view.choices.map((choice, i) => {
          const isRight = over && view.right === i;
          return (
            <li key={i}>
              <button
                type="button"
                aria-pressed={chosen === i}
                disabled={over || chosen !== null}
                onClick={() => {
                  setTapped(i);
                  void act({ type: "answer", round: view.round, choice: i });
                }}
                className={cn(
                  "flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-2xl border bg-card/60 px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-default",
                  chosen === i && !over && "border-primary bg-primary/20",
                  isRight && "border-primary bg-primary text-primary-foreground",
                  over && !isRight && chosen !== i && "opacity-60"
                )}
              >
                <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-current/15 font-bold"><span>{isRight ? <Check className="h-5 w-5" /> : over && chosen === i ? <X className="h-5 w-5" /> : LETTERS[i]}</span></span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-base font-semibold wrap-anywhere">{choice.label}</span>
                  {choice.detail && <span className="block truncate text-sm opacity-80">{choice.detail}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}

function PhoneQuiz({ onClose }: { onClose: () => void }) {
  const { view, known, busy, error, act } = useQuizStore();
  const [leaving, setLeaving] = useState(false);
  useEffect(() => followQuiz({ playing: true }), []);
  useKeepAwake(Boolean(view));
  const joined = view !== null && view.you !== null;
  const running = view?.phase === "question" || view?.phase === "answer" || view?.phase === "loading";
  const leave = () => {
    // Everyone would wait for the answers of someone who isn't there
    if (joined) void act({ type: "leave" });
    onClose();
  };
  const close = () => {
    if (joined && running && !leaving) setLeaving(true);
    else leave();
  };
  return (
    <PhoneDialog label="Guess the song" title="Guess the song" onClose={close}>
      {leaving && joined && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card/60 p-3">
          <p className="min-w-40 flex-1 text-sm">Leave the game? Your points will be gone.</p>
          <Button variant="secondary" className="rounded-full" onClick={() => setLeaving(false)}>Stay</Button>
          <Button className="rounded-full" onClick={leave}>Leave</Button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!view ? (
        <p role="status" className="py-10 text-center text-sm text-muted-foreground">
          {known ? "No game is on right now. On the TV, press OK and choose Guess the song." : "Looking for the game…"}
        </p>
      ) : !joined ? (
        <NameForm button={running ? "Join the game" : "Join"} busy={busy} onName={(name) => void act({ type: "join", name })} />
      ) : view.phase === "loading" ? (
        <p role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Picking songs…</p>
      ) : view.phase === "question" || view.phase === "answer" ? (
        <Answers key={`${view.id} ${view.round}`} view={view} />
      ) : (
        <>
          <p role="status" className="pt-2 text-center text-lg font-bold">{view.phase === "end" ? "That was the last one" : "You're in. Look at the TV."}</p>
          {view.problem && <p role="alert" className="text-center text-sm text-muted-foreground">{view.problem}</p>}
          <Players view={view} places={view.phase === "end"} />
          <Button size="lg" className="h-12 w-full rounded-full text-base" disabled={busy} onClick={() => void act({ type: "start" })}><Play className="fill-current" /> {view.phase === "end" ? "Play again" : "Start when everyone's here"}</Button>
        </>
      )}
    </PhoneDialog>
  );
}

/** Someone scanned the code on the TV. Only the first button that sees it opens what it's for. */
const taken = new Set<string>();
export function takeInvite(to: "quiz" | "karaoke"): boolean {
  if (typeof window === "undefined" || taken.has(to)) return false;
  taken.add(to);
  return new URLSearchParams(window.location.search).has(to);
}

/** Web player: joins the game on the TV. There's nothing here while no game is on. */
export function PhoneQuizButton({ className, onOpen }: { className?: string; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const on = useQuizStore((s) => s.view !== null);
  // The page was loaded again in the middle of a game
  const playing = useQuizStore((s) => s.view !== null && s.view.you !== null);
  useEffect(() => {
    // The TV window and Glint itself aren't phones
    if (isTauriRuntime()) return;
    if (takeInvite("quiz")) setOpen(true);
    return followQuiz({});
  }, []);
  useEffect(() => {
    if (playing) setOpen(true);
  }, [playing]);
  const close = useCallback(() => setOpen(false), []);
  if (isTauriRuntime() || (!on && !open)) return null;
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Guess the song"
        title="Guess the song"
        className={cn("shrink-0 rounded-full text-primary", className)}
        onClick={() => {
          onOpen?.();
          setOpen(true);
        }}
      >
        <Trophy />
      </Button>
      {open && <PhoneQuiz onClose={close} />}
    </>
  );
}
