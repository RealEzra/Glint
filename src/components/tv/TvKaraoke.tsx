import { type CSSProperties, type MutableRefObject, useEffect, useMemo, useRef, useState } from "react";
import { Hand, Loader2, Mic2, Play, SkipForward, X } from "lucide-react";
import { useTint } from "@/components/foryou/tint";
import { QrCode } from "@/components/shared/QrCode";
import { SyncedLyrics } from "@/components/shared/SyncedLyrics";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useLyrics } from "@/hooks/useLyrics";
import { useRemoteCover } from "@/hooks/useRemoteCover";
import { followKaraoke, useKaraokeStore } from "@/lib/companion/karaoke";
import { useSecondsUntil } from "@/lib/companion/room";
import { countIn } from "@/lib/karaoke/countIn";
import { type EntryView, type KaraokeView, NEXT_MS } from "@/lib/karaoke/night";
import { lyricsPosition } from "@/lib/lyrics/tapTiming";
import { buildTimeline } from "@/lib/lyrics/timeline";
import { useHoldsStill } from "@/lib/motion";
import { playerColor } from "@/lib/quiz/colors";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** Nobody chose anything for so long, and the same picture would burn into the screen. */
const CLOSES_AFTER_MS = 15 * 60_000;
const ASK_AGAIN_MS = 5000;
/** More hands than this at once only cover each other. */
const MOST_HANDS = 24;
const HAND_MS = 2600;
const SHOWN = 6;

function Dot({ view, singer }: { view: KaraokeView; singer: number }) {
  const { name, color } = view.singers[singer] ?? { name: "", color: 0 };
  return <span aria-hidden className="tv-quiz-dot" style={{ background: playerColor(color) }}>{[...name][0]?.toUpperCase()}</span>;
}

function Turn({ view, entry }: { view: KaraokeView; entry: EntryView }) {
  return (
    <li className="tv-quiz-player">
      <Dot view={view} singer={entry.singer} />
      <span className="min-w-0 flex-1 truncate">{view.singers[entry.singer]?.name}<span className="font-normal opacity-80"> · {entry.title}</span></span>
    </li>
  );
}

function Order({ view }: { view: KaraokeView }) {
  if (view.list.length === 0) return null;
  const more = view.list.length - SHOWN;
  return (
    <div>
      <ol className="tv-quiz-players" aria-label={view.now ? "After that" : "On the list"}>{view.list.slice(0, SHOWN).map((entry) => <Turn key={entry.id} view={view} entry={entry} />)}</ol>
      {more > 0 && <p className="tv-quiz-text opacity-75">And {more} more</p>}
    </div>
  );
}

function Lobby({ view, phones }: { view: KaraokeView; phones?: string }) {
  const { act, busy } = useKaraokeStore.getState();
  const ready = view.list.length > 0;
  return (
    <>
      <div className="tv-quiz-main">
        {phones && <div className="tv-quiz-code"><QrCode value={phones} label="Code that opens karaoke on a phone" className="h-full w-full" /></div>}
        <div className="min-w-0 flex-1">
          <h2 className="tv-quiz-title">{view.singers.length > 0 && !ready ? "Who sings next?" : "Karaoke night"}</h2>
          <p className="tv-quiz-text">{phones ? "Scan the code and choose a song on your phone." : "Open Glint on your phones, tap the microphone and choose a song."} Everyone gets a turn before anyone sings twice.</p>
          <p className="tv-quiz-text opacity-75">New phones ask for a code first. It's on your computer, in Settings &gt; Phones and TVs.</p>
          {view.singers.length > 0 && <p className="tv-quiz-text mt-[1em] font-semibold">Here tonight: {view.singers.map((s) => s.name).join(", ")}</p>}
          {!ready && <p role="status" className="tv-quiz-text mt-[1em] font-semibold">Waiting for a song…</p>}
        </div>
      </div>
      <Order view={view} />
      <div data-tv-row>
        <button type="button" data-main aria-disabled={!ready} onClick={() => ready && !busy && void act({ type: "next" })}><Play /> Start</button>
      </div>
    </>
  );
}

function Next({ view, entry }: { view: KaraokeView; entry: EntryView }) {
  const { act } = useKaraokeStore.getState();
  const seconds = useSecondsUntil(useKaraokeStore((s) => s.endsAt));
  const cover = useRemoteCover(entry.cover);
  return (
    <>
      <div className="tv-quiz-main">
        <div className="tv-quiz-picture">{cover ? <img src={cover} alt="" /> : <Mic2 aria-hidden />}</div>
        <div className="flex min-w-0 flex-1 flex-col gap-[1em]">
          <div>
            <p className="tv-quiz-text mt-0!">Up next</p>
            <h2 className="tv-karaoke-name">{view.singers[entry.singer]?.name}</h2>
            <p className="tv-quiz-title tv-clamp mt-[0.3em]">{entry.title}</p>
            <p className="tv-quiz-text tv-clamp">{entry.artist}</p>
          </div>
          <div aria-hidden className="tv-track"><div style={{ transform: `scaleX(${(seconds * 1000) / NEXT_MS})` }} /></div>
        </div>
      </div>
      <Order view={view} />
      <div data-tv-row><button type="button" data-main onClick={() => void act({ type: "next" })}><Play /> Start now</button></div>
    </>
  );
}

/** 3, 2, 1 before the first words and after long breaks. */
function CountIn() {
  const track = usePlayerStore((s) => s.track);
  const offsetMs = useAppStore((s) => s.lyricsOffsetMs);
  const { data } = useLyrics(track, Boolean(track));
  const timeline = useMemo(() => buildTimeline(data?.syncedLines ?? [], track?.durationMs ?? 0), [data, track?.durationMs]);
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    const look = () => setCount(countIn(timeline, lyricsPosition(usePlayerStore.getState(), offsetMs, Date.now())));
    look();
    const timer = window.setInterval(look, 100);
    return () => window.clearInterval(timer);
  }, [timeline, offsetMs]);
  return count === null ? null : <p key={count} aria-hidden className="tv-karaoke-count">{count}</p>;
}

function Singing({ view, entry }: { view: KaraokeView; entry: EntryView }) {
  const { act } = useKaraokeStore.getState();
  const then = view.list[0];
  return (
    <>
      <div className="flex items-center gap-[1.5em]">
        <p className="tv-quiz-player tv-karaoke-singer"><Dot view={view} singer={entry.singer} /><span className="truncate">{view.singers[entry.singer]?.name}</span></p>
        <p className="tv-quiz-text mt-0! min-w-0 flex-1 truncate">{entry.title} · {entry.artist}</p>
      </div>
      <div className="tv-karaoke-words">
        <CountIn />
        <ScrollArea className="tv-lyrics"><SyncedLyrics className="tv-lines" /></ScrollArea>
      </div>
      <div data-tv-row className="items-center">
        {then && <span className="tv-quiz-text mt-0! mr-[1em] min-w-0 truncate">Then: {view.singers[then.singer]?.name} with {then.title}</span>}
        <button type="button" data-first aria-pressed={!view.quiet} onClick={() => void act({ type: "voice", quiet: !view.quiet })}><Mic2 /> Singer on the record: {view.quiet ? "quieter" : "as it is"}</button>
        <button type="button" data-main onClick={() => void act({ type: "next" })}><SkipForward /> Done</button>
      </div>
    </>
  );
}

interface Raised {
  id: number;
  singer: number;
  x: number;
  tilt: number;
}
let hands = 0;

/** A hand goes up for each clap, in the color of whoever clapped. */
function Hands({ view }: { view: KaraokeView }) {
  const still = useHoldsStill();
  const light = useAppStore((s) => s.tv.light);
  const [raised, setRaised] = useState<Raised[]>([]);
  const before = useRef(view.claps);
  const timers = useRef(new Set<number>());
  useEffect(() => {
    const waiting = timers.current;
    return () => waiting.forEach((t) => window.clearTimeout(t));
  }, []);
  useEffect(() => {
    const fresh = view.claps.flatMap((count, singer) =>
      Array.from({ length: Math.max(0, Math.min(8, count - (before.current[singer] ?? 0))) }, (): Raised => ({ id: ++hands, singer, x: 6 + Math.random() * 88, tilt: Math.random() * 36 - 18 }))
    );
    before.current = view.claps;
    if (fresh.length === 0) return;
    setRaised((all) => [...all, ...fresh].slice(-MOST_HANDS));
    const ids = new Set(fresh.map((h) => h.id));
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      setRaised((all) => all.filter((h) => !ids.has(h.id)));
    }, HAND_MS + 600);
    timers.current.add(timer);
  }, [view.claps]);
  if (still || light) {
    // Who claps, without anything flying
    return <ul className="tv-karaoke-clappers">{view.claps.map((count, i) => count > 0 && <li key={i}><Dot view={view} singer={i} /></li>)}</ul>;
  }
  return (
    <div aria-hidden className="tv-karaoke-hands">
      {raised.map((h, i) => (
        <span key={h.id} style={{ left: `${h.x}%`, "--tilt": `${h.tilt}deg`, animationDelay: `${(i % 8) * 60}ms`, background: playerColor(view.singers[h.singer]?.color ?? 0) } as CSSProperties}><Hand /></span>
      ))}
    </div>
  );
}

function Applause({ view, entry }: { view: KaraokeView; entry: EntryView }) {
  const { act } = useKaraokeStore.getState();
  return (
    <>
      <Hands view={view} />
      <div className="tv-quiz-main justify-center">
        <div className="text-center">
          <p className="tv-quiz-text">That was</p>
          <h2 className="tv-karaoke-name">{view.singers[entry.singer]?.name}</h2>
          <p className="tv-quiz-text">with {entry.title}</p>
          {view.singers.length > 1 && <p className="tv-quiz-text mt-[1.4em] font-semibold">Tap on your phone to clap</p>}
        </div>
      </div>
      <div data-tv-row><button type="button" data-main onClick={() => void act({ type: "next" })}><SkipForward /> Go on</button></div>
    </>
  );
}

/** Karaoke for everyone in the room: songs come from phones, and the words are here. `mayLeave` lets Back ask once more while someone sings. */
export function TvKaraoke({ phones, mayLeave, onDone }: { phones?: string; mayLeave: MutableRefObject<() => boolean>; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const { view, known, error, act } = useKaraokeStore();
  const [leaving, setLeaving] = useState(false);
  const tint = useTint(useRemoteCover(view?.now?.cover ?? null), "violet");

  useEffect(() => {
    const stop = followKaraoke({ screen: true, playing: true });
    return () => {
      void useKaraokeStore.getState().act({ type: "close" });
      stop();
    };
  }, []);
  // Another TV may show one already
  const opened = useRef(false);
  useEffect(() => {
    if (!known || opened.current) return;
    opened.current = true;
    if (!view) void act({ type: "open" });
  }, [known, view, act]);

  const phase = view?.phase;
  const waits = !view || (phase === "lobby" && view.list.length === 0);
  const asked = useRef(false);
  mayLeave.current = () => {
    if (waits || asked.current) return true;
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

  // The button from before may be gone, and the remote needs a place to go on from. OK by accident shouldn't end a song.
  useEffect(() => (root.current?.querySelector<HTMLElement>("[data-first]") ?? root.current?.querySelector<HTMLElement>("[data-main]"))?.focus({ preventScroll: true }), [phase, view?.now?.id]);
  const done = useRef(onDone);
  done.current = onDone;
  const people = view?.singers.length;
  useEffect(() => {
    if (!waits) return;
    const timer = window.setTimeout(() => done.current(), CLOSES_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [waits, people]);

  const problem = error || view?.problem;
  return (
    <div ref={root} role="dialog" aria-label="Karaoke night" className="tv-quiz tv-karaoke" style={tint} onClick={(e) => e.stopPropagation()}>
      {!view ? (
        <div className="tv-quiz-main flex-col justify-center gap-[1em]" role="status">
          {error ? <p className="tv-quiz-text">{error}</p> : <><Loader2 className="h-[3em] w-[3em] animate-spin" /><p className="tv-quiz-text">Getting ready…</p></>}
        </div>
      ) : !view.now ? (
        <Lobby view={view} phones={phones} />
      ) : phase === "next" ? (
        <Next view={view} entry={view.now} />
      ) : phase === "singing" ? (
        <Singing view={view} entry={view.now} />
      ) : (
        <Applause view={view} entry={view.now} />
      )}
      {view && problem && <p role="alert" className="tv-quiz-leave">{problem}</p>}
      {view && waits && <div data-tv-row><button type="button" onClick={onDone}><X /> Close</button></div>}
      {leaving && !waits && <p role="alert" className="tv-quiz-leave">Press Back again to end karaoke night</p>}
    </div>
  );
}
