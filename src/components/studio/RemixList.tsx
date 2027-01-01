import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Circle, LoaderCircle, Pencil, Play, Square, Trash2 } from "lucide-react";
import { useTrackFinder } from "@/components/library/useLibrary";
import { pictureOf, type Remix, type RemixTake } from "@/lib/studio/remix";
import { playRemix, recordRemix, stopRemix, useRemixDeck } from "@/lib/studio/remixDeck";
import { formatDuration } from "@/lib/utils";
import { libraryCopy } from "@/store/djStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { useRemixStore } from "@/store/remixStore";

const LONGEST_NAME = 60;

/** Hands a problem to the person instead of the console. */
function tryTo(then: () => void) {
  try {
    then();
  } catch (e) {
    useMessageStore.getState().showError((e as Error).message);
  }
}

/** Records what someone does to the song, and plays it again. */
export function RemixList() {
  const track = usePlayerStore((s) => s.track);
  const saved = useRemixStore((s) => s.remixes);
  const { mode, id } = useRemixDeck();
  const finder = useTrackFinder();
  const remixes = useMemo(() => {
    const path = saved.length > 0 && libraryCopy(track, finder)?.path;
    return path ? saved.filter((r) => r.path === path || finder.find(r)?.path === path) : [];
  }, [saved, track, finder]);
  const recording = mode === "recording";

  return (
    <div className="studio-remixes">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button"
          className="studio-key studio-record"
          data-on={recording || undefined}
          title={recording ? "Stops and saves the remix" : "Records the filter, the effects and the pads"}
          onClick={() => (recording ? stopRemix() : recordRemix())}
        >
          {recording ? <Square aria-hidden /> : <Circle aria-hidden />} {recording ? "Stop" : "Record your remix"}
        </button>
        {recording ? <RecordedTime /> : remixes.length === 0 && (
          <p className="min-w-0 flex-1 basis-40 text-xs text-muted-foreground">Turn knobs, hold effects and play pads. Glint can do it all again.</p>
        )}
      </div>
      <p role="status" className="sr-only">{recording ? "Recording" : mode === "playing" ? "Playing your remix" : ""}</p>
      {remixes.length > 0 && (
        <ul aria-label="Your remixes of this song" className="studio-remix-list">
          {remixes.map((remix) => <RemixRow key={remix.id} remix={remix} mode={id === remix.id ? mode : "idle"} waits={recording} />)}
        </ul>
      )}
    </div>
  );
}

function RecordedTime() {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const timer = window.setInterval(() => setMs(performance.now() - start), 250);
    return () => window.clearInterval(timer);
  }, []);
  return <span className="studio-recorded"><i aria-hidden />{formatDuration(ms)}</span>;
}

function RemixRow({ remix, mode, waits }: { remix: Remix; mode: "idle" | "recording" | "opening" | "playing"; waits: boolean }) {
  const [naming, setNaming] = useState(false);
  const { remove, rename } = useRemixStore();
  const { name } = remix;
  const on = mode !== "idle";
  const pencil = useRef<HTMLButtonElement | null>(null);

  const saveName = (e?: FormEvent<HTMLFormElement>) => {
    e?.preventDefault();
    const typed = String(e ? new FormData(e.currentTarget).get("name") : "").trim();
    if (typed && typed !== name) tryTo(() => rename(remix.id, typed));
    setNaming(false);
    window.setTimeout(() => pencil.current?.focus({ preventScroll: true }));
  };

  return (
    <li data-on={on || undefined}>
      <button
        type="button"
        className="studio-remix-play"
        aria-label={on ? `Stop ${name}` : `Play ${name}`}
        title={on ? "Stop" : "Play"}
        disabled={waits}
        onClick={() => (on ? stopRemix() : void playRemix(remix))}
      >
        {mode === "opening" ? <LoaderCircle className="animate-spin" /> : on ? <Square className="fill-current" /> : <Play className="fill-current" />}
      </button>
      {naming ? (
        <form className="min-w-0 flex-1" onSubmit={saveName}>
          <input
            name="name"
            autoFocus
            aria-label="Name of the remix"
            defaultValue={name}
            maxLength={LONGEST_NAME}
            className="studio-remix-name"
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => e.currentTarget.form?.requestSubmit()}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              e.currentTarget.value = name;
              e.currentTarget.form?.requestSubmit();
            }}
          />
        </form>
      ) : (
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-semibold">{name}</span>
          <span className="block text-[0.6875rem] tabular-nums text-muted-foreground">{formatDuration(remix.fromMs)} – {formatDuration(remix.toMs)}</span>
        </span>
      )}
      <Picture take={remix} playing={mode === "playing"} />
      <button ref={pencil} type="button" className="studio-remix-button" aria-label={`Rename ${name}`} title="Rename" onClick={() => setNaming(true)}><Pencil /></button>
      <button
        type="button"
        className="studio-remix-button"
        aria-label={`Remove ${name}`}
        title="Remove"
        onClick={() => {
          if (on) stopRemix();
          tryTo(() => {
            const undo = remove(remix.id);
            useMessageStore.getState().show(`Removed “${name}”`, { undo: () => tryTo(undo) });
          });
        }}
      >
        <Trash2 />
      </button>
    </li>
  );
}

const WIDTH = 100;
const HEIGHT = 20;

/** The filter as a line, held effects behind it and pads below. */
function Picture({ take, playing }: { take: RemixTake; playing: boolean }) {
  const { pads, holds, filter } = useMemo(() => pictureOf(take), [take]);
  const y = (value: number) => (HEIGHT - 5) / 2 - value * 6;
  const line = filter.map(({ at, value }, i) => `${i === 0 ? "M0 " : `H${(at * WIDTH).toFixed(1)}V`}${y(value).toFixed(1)}`).join("");
  const bars = (parts: typeof pads) => parts.map(({ from, to }) => ({ x: from * WIDTH, width: Math.max(0.8, (to - from) * WIDTH - 0.4) }));
  return (
    <svg aria-hidden viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="studio-remix-picture">
      {bars(holds).map((bar, i) => <rect key={i} {...bar} y={0} height={HEIGHT} className="studio-remix-hold" />)}
      <path d={`${line}H${WIDTH}`} />
      {bars(pads).map((bar, i) => <rect key={i} {...bar} y={HEIGHT - 4} height={4} />)}
      {playing && <Playhead take={take} />}
    </svg>
  );
}

function Playhead({ take: { fromMs, toMs } }: { take: RemixTake }) {
  const ref = useRef<SVGLineElement | null>(null);
  useEffect(() => {
    let frame = 0;
    const move = () => {
      const at = ((usePlayerStore.getState().pads()?.positionMs ?? 0) - fromMs) / (toMs - fromMs);
      const x = String(Math.min(1, Math.max(0, at)) * WIDTH);
      ref.current?.setAttribute("x1", x);
      ref.current?.setAttribute("x2", x);
      frame = requestAnimationFrame(move);
    };
    move();
    return () => cancelAnimationFrame(frame);
  }, [fromMs, toMs]);
  return <line ref={ref} y1={0} y2={HEIGHT} />;
}
