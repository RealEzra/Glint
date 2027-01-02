import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Ear, Mic2, Pause, RotateCcw, SkipForward, X } from "lucide-react";
import { Segmented } from "@/components/settings/controls";
import { QuietWords, SungWords, wordStyle } from "@/components/shared/SungWords";
import { Button } from "@/components/ui/button";
import { useLyricClock } from "@/hooks/useLyricClock";
import { useLyrics } from "@/hooks/useLyrics";
import { useRomanized } from "@/hooks/useRomanized";
import { effectsWork, useEffectsWork } from "@/lib/effects/available";
import { useEffectPrefs } from "@/lib/effects/prefs";
import { keep } from "@/lib/keep";
import type { LyricLine } from "@/lib/lyrics/lrclib";
import { firstLetter, followTurn, leadIn, LEAD_MS, partAt, type PartSize, singParts, type SingState } from "@/lib/lyrics/singBack";
import { lyricsPosition } from "@/lib/lyrics/tapTiming";
import { buildTimeline, type TimelineItem } from "@/lib/lyrics/timeline";
import { sungWords } from "@/lib/lyrics/words";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useEffectsStore } from "@/store/effectsStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useJamStore } from "@/store/jamStore";
import { usePlayerStore } from "@/store/playerStore";
import { useSongHold } from "@/store/songHoldStore";

const LOOK_MS = 40;
/** The player needs a moment to get where it was sent. */
const SEEK_MS = 1500;
const SAVED_KEY = "glint_singback_v1";
const NO_LINES: LyricLine[] = [];

type Help = "words" | "letters" | "none";
const HELP = [{ id: "words", label: "All words" }, { id: "letters", label: "First letters" }, { id: "none", label: "No words" }] as const;
const SIZES = [{ id: "lines", label: "2 lines" }, { id: "verse", label: "A verse" }] as const;

function readSaved(): { help: Help; size: PartSize } {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "{}") ?? {};
    return { help: HELP.some((h) => h.id === saved.help) ? saved.help : "words", size: saved.size === "lines" ? "lines" : "verse" };
  } catch {
    return { help: "words", size: "verse" };
  }
}

/** Whether this song can be sung back: Glint has to play it, to turn the singer down. In a Jam it would take everyone back. */
export function useSingBack() {
  const track = usePlayerStore((s) => s.track);
  const alone = useJamStore((s) => s.phase === "off");
  const works = useEffectsWork();
  const { data } = useLyrics(track, Boolean(track));
  const [on, setOn] = useState(false);
  const stop = useCallback(() => setOn(false), []);
  return { can: works && alone && Boolean(data?.syncedLines.length), on, start: () => setOn(true), stop };
}

/** A line to sing from memory. A tap shows its words. */
function HiddenLine({ item, help, onPeek }: { item: TimelineItem; help: Help; onPeek: () => void }) {
  const words = useMemo(() => sungWords(item), [item]);
  return (
    <button type="button" aria-label="Show this line" title="Show this line" className="sing-hidden" onClick={onPeek}>
      {words.map((word, i) => {
        const [shown, rest] = help === "letters" ? firstLetter(word.text) : ["", word.text];
        return (
          <Fragment key={i}>
            <span className="karaoke-word sing-blank inline-block" style={wordStyle(word, item, 0.6)}>{shown}<span className="invisible">{rest}</span></span>
            {word.space && " "}
          </Fragment>
        );
      })}
    </button>
  );
}

/** Each part of the song plays with its singer, and then once more for whoever is listening. */
export function SingBack({ onEnd }: { onEnd: () => void }) {
  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const offsetMs = useAppStore((s) => s.lyricsOffsetMs);
  const alone = useJamStore((s) => s.phase === "off");
  const works = useEffectsWork();
  const { data, isLoading } = useLyrics(track, Boolean(track));
  const { lyrics, below } = useRomanized(data);
  const durationMs = track?.durationMs ?? 0;
  const synced = lyrics?.syncedLines ?? NO_LINES;
  const timeline = useMemo(() => buildTimeline(synced, durationMs), [synced, durationMs]);

  const [{ help, size }, setSaved] = useState(readSaved);
  const save = (change: { help?: Help; size?: PartSize }) => setSaved((before) => ({ ...before, ...change }));
  useEffect(() => void keep(SAVED_KEY, JSON.stringify({ help, size })), [help, size]);
  const parts = useMemo(() => singParts(synced, data?.plainLyrics ?? null, durationMs, offsetMs, size), [synced, data, durationMs, offsetMs, size]);

  const [state, setState] = useState<SingState>({ part: 0, turn: "listen" });
  /** Beats until the singing starts, from 3 to 1. */
  const [count, setCount] = useState(0);
  const [peeked, setPeeked] = useState<ReadonlySet<number>>(new Set());
  /** The parts that were sung, and whether that was without looking. */
  const [sung, setSung] = useState<ReadonlyMap<number, boolean>>(new Map());
  const sent = useRef<{ to: number; until: number } | null>(null);
  const latest = useRef({ parts, state, help, peeked });
  latest.current = { parts, state, help, peeked };

  const activeLine = useRef<HTMLElement | null>(null);
  const activeIndex = useLyricClock(timeline, synced, activeLine);
  const active = timeline[activeIndex];

  const turnTo = useCallback((next: SingState, seek?: number) => {
    latest.current.state = next;
    setState(next);
    setPeeked(new Set());
    if (seek === undefined) return;
    sent.current = { to: seek, until: Date.now() + SEEK_MS };
    void usePlayerStore.getState().seek(seek);
  }, []);
  const begin = useCallback((part: number, turn: SingState["turn"]) => {
    const { parts } = latest.current;
    if (!parts[part]) return;
    turnTo({ part, turn }, leadIn(parts[part]));
    const player = usePlayerStore.getState();
    if (!player.isPlaying) void player.togglePlay();
  }, [turnTo]);

  // Starts with the part that's playing now, and again when the parts are others
  useEffect(() => {
    setSung(new Map());
    if (parts.length === 0) return;
    const at = lyricsPosition(usePlayerStore.getState(), 0, Date.now());
    begin(Math.min(parts.length - 1, partAt(parts, at)), "listen");
  }, [parts, begin]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const { parts, state, help, peeked } = latest.current;
      const player = usePlayerStore.getState();
      const at = lyricsPosition(player, 0, Date.now());
      const { current: target } = sent;
      if (target) {
        if (Math.abs(at - target.to) > 1000 && Date.now() < target.until) return;
        sent.current = null;
      }
      const part = parts[state.part];
      const left = part && state.turn === "sing" ? part.from - at : 0;
      setCount(left > 0 ? Math.min(3, Math.ceil(left / (LEAD_MS / 3))) : 0);
      const next = followTurn(parts, state, at);
      if (!next) return;
      // Only who came to its end has sung it
      if (state.turn === "sing" && part && at >= part.to && next.state.part === state.part + 1)
        setSung((all) => new Map(all).set(state.part, help !== "words" && peeked.size === 0));
      turnTo(next.state, next.seek);
    }, LOOK_MS);
    return () => window.clearInterval(timer);
  }, [turnTo]);

  // The singer is quiet for one turn, and afterwards as before
  const before = useRef(0);
  useEffect(() => {
    before.current = useEffectsStore.getState().effects.lessVocals;
    useExtrasStore.getState().clearLoop();
    useSongHold.setState({ held: true });
    return () => {
      useSongHold.setState({ held: false });
      useEffectsStore.getState().setEffects({ lessVocals: before.current });
    };
  }, []);
  const singing = state.turn === "sing" && Boolean(parts[state.part]);
  useEffect(() => {
    if (effectsWork()) useEffectsStore.getState().setEffects({ lessVocals: singing ? Math.max(0.9, useEffectPrefs.getState().karaoke) : 0 });
  }, [singing]);

  // Someone else plays the music now, or others listen too
  useEffect(() => {
    if (!works || !alone) onEnd();
  }, [works, alone, onEnd]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("[role=dialog][data-state=open]")) return;
      e.preventDefault();
      onEnd();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onEnd]);

  const list = useRef<HTMLDivElement | null>(null);
  const part = parts[state.part];
  const row = part && active ? part.lines.findIndex((l) => l.timeMs === active.timeMs) : -1;
  useEffect(() => {
    const still = document.documentElement.dataset.reduceMotion === "true";
    list.current?.children[Math.max(0, row)]?.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
  }, [row, state]);

  const over = parts.length > 0 && !part;
  const byHeart = [...sung.values()].filter(Boolean).length;
  const headline = !isPlaying ? "Paused" : singing ? (count > 0 ? `Your turn in ${count}` : "Your turn") : "Listen";
  const Icon = !isPlaying ? Pause : singing ? Mic2 : Ear;
  return (
    <div className="sing-back relative z-10 flex min-h-0 flex-1 flex-col" data-turn={singing ? "sing" : "listen"}>
      {over || parts.length === 0 ? (
        <div role="status" className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col justify-center px-5 sm:px-10">
          {over ? (
            <>
              <p className="text-3xl font-bold tracking-tight sm:text-5xl">{sung.size === parts.length ? "You sang the whole song." : sung.size > 0 ? `You sang ${sung.size} of ${parts.length} parts.` : "That was the last part."}</p>
              {byHeart > 0 && <p className="mt-3 text-lg font-medium text-foreground/80">{byHeart === sung.size ? "All of them by heart." : `${byHeart} of them by heart.`}</p>}
            </>
          ) : <p className="text-lg font-medium text-foreground/80">{isLoading ? "Looking for the lyrics" : "This song has no timed lyrics. Play another one to go on."}</p>}
        </div>
      ) : (
        <>
          <p role="status" className="sing-turn mx-auto mt-3"><Icon /> {headline}</p>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div ref={list} className="sing-lines mx-auto flex min-h-full max-w-5xl flex-col justify-center px-5 py-6 sm:px-10" data-many={part.lines.length > 5 || undefined}>
              {part.lines.map((item, i) => {
                const now = i === row && isPlaying && count === 0;
                const hidden = singing && help !== "words" && !peeked.has(item.timeMs);
                const latin = below?.get(item.text);
                return (
                  <div key={item.timeMs} ref={(el) => void (i === row && (activeLine.current = el))} className={cn("sing-line relative isolate", i === row && "lyric-line-active")} data-now={i === row || undefined} style={i === row ? undefined : { "--line-progress": row > i ? 1 : 0 } as React.CSSProperties}>
                    {hidden ? <HiddenLine item={item} help={help} onPeek={() => setPeeked((all) => new Set(all).add(item.timeMs))} />
                      : i === row ? <SungWords item={item} playing={now} glow={singing} /> : <QuietWords text={item.text} />}
                    {latin && !hidden && <span lang="und-Latn" className="mt-0.5 block text-[max(0.55em,0.8125rem)] font-semibold text-foreground/80">{latin}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      <section aria-label="Sing it back" className="play-tray mx-auto mb-4 w-[calc(100%-2.5rem)] max-w-[59rem]">
        {parts.length > 1 && (
          <div className="sing-parts" role="group" aria-label={over ? "Parts of the song" : `Part ${state.part + 1} of ${parts.length}`}>
            {parts.map((p, i) => (
              <button key={p.from} type="button" tabIndex={-1} title={`Part ${i + 1}: ${p.lines[0].text}`} aria-label={`Part ${i + 1}`} aria-current={i === state.part || undefined} data-sung={sung.has(i) || undefined} style={{ flexGrow: p.lines.length }} onClick={() => begin(i, "listen")} />
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="What you see while you sing" options={HELP} value={help} onChange={(help) => save({ help })} />
          <Segmented label="How much at once" options={SIZES} value={size} onChange={(size) => save({ size })} />
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {over ? <Button size="sm" className="rounded-full" onClick={() => begin(0, "listen")}><RotateCcw /> From the top</Button> : part && (
              <>
                <Button size="sm" variant="ghost" className="rounded-full" onClick={() => begin(state.part, "listen")}><Ear /> Hear it again</Button>
                <Button size="sm" variant={singing ? "ghost" : "default"} className="rounded-full" onClick={() => begin(state.part, "sing")}><Mic2 /> {singing ? "Sing it again" : "Sing it now"}</Button>
                {state.part + 1 < parts.length && <Button size="sm" variant="ghost" className="rounded-full" onClick={() => begin(state.part + 1, "listen")}><SkipForward /> Next part</Button>}
              </>
            )}
            <Button size="sm" variant="ghost" className="rounded-full" onClick={onEnd}><X /> Done</Button>
          </div>
        </div>
      </section>
    </div>
  );
}
