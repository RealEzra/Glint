import { useEffect, useRef, useState } from "react";
import { Pause, Play, SkipBack, SkipForward, Square } from "lucide-react";
import { useMet } from "@/components/party/Met";
import { Segmented } from "@/components/settings/controls";
import { useFrames } from "@/components/studio/Screen";
import { useSummon } from "@/lib/party/summon";
import { useReducedMotion } from "@/lib/motion";
import { spools } from "@/lib/studio/dsp";
import { currentLevel } from "@/lib/studio/sound";
import { useStudioStore } from "@/lib/studio/studioStore";
import type { TapeLook } from "@/lib/studio/tools";
import { cn, formatDuration, formatLength } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";
import { useTapeStore } from "@/store/tapeStore";

/** How much of the whole tape winds past in a second when the song jumps. */
const WINDING = 1.1;
/** Radians a full spool turns per second while playing. Smaller ones turn faster. */
const PLAYING = 1.5;
const LIGHTS = 14;
/** Half of the time it takes to turn the tape over. The same as in studio.css. */
const HALF_TURN_MS = 210;

const LOOKS: { id: TapeLook; label: string }[] = [{ id: "deck", label: "Tape deck" }, { id: "boombox", label: "Boombox" }];

/** Where the song is, from 0 to 1. */
function progressNow(): number {
  const { track, progressMs, progressUpdatedAt, isPlaying, speed } = usePlayerStore.getState();
  if (!track?.durationMs) return 0;
  return Math.min(1, (progressMs + (isPlaying ? (Date.now() - progressUpdatedAt) * speed : 0)) / track.durationMs);
}

export function TapeTool() {
  const look = useStudioStore((s) => s.tapeLook);
  const boombox = look === "boombox";
  return (
    <div className="flex h-full flex-col justify-between gap-3">
      <div className={cn("studio-tape", boombox && "studio-boombox")}>
        {boombox && <Lights />}
        {boombox && <Speaker />}
        <Cassette />
        {boombox && <Speaker />}
        <Keys />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Counter />
        <Segmented label="Look" options={LOOKS} value={look} onChange={(tapeLook) => useStudioStore.getState().change({ tapeLook })} />
      </div>
    </div>
  );
}

function Counter() {
  const progressMs = usePlayerStore((s) => s.progressMs);
  const durationMs = usePlayerStore((s) => s.track?.durationMs);
  return <p className="studio-counter tabular-nums">{formatDuration(progressMs)} <span>/ {formatLength(durationMs)}</span></p>;
}

/** Which side of the tape is up. The other one has the next song on its label, and turns back when that one starts. */
function useSides(calm: boolean) {
  const surprises = useAppStore((s) => s.surprises);
  const song = usePlayerStore((s) => s.track?.id ?? "");
  const [turnedDuring, setTurnedDuring] = useState<string | null>(null);
  const [{ side, moved }, setSide] = useState<{ side: "A" | "B"; moved: boolean }>({ side: "A", moved: false });
  useSummon("side-b", () => setTurnedDuring(song));
  const up = surprises && turnedDuring === song ? "B" : "A";
  useEffect(() => {
    if (side === up) return;
    // Halfway it's seen from the edge, so nobody sees the label change
    const timer = window.setTimeout(() => setSide({ side: up, moved: true }), calm ? 0 : HALF_TURN_MS);
    return () => window.clearTimeout(timer);
  }, [side, up, calm]);
  return { side, moved, turning: side !== up, turnOver: surprises ? () => setTurnedDuring(up === "A" ? song : null) : null };
}

function Cassette() {
  // A mixtape brings its own label
  const mixtape = useTapeStore((s) => (s.deck ? s.tapes.find((t) => t.id === s.deck?.id) : undefined));
  const song = usePlayerStore((s) => s.track?.title);
  const title = mixtape ? mixtape.label || "Untitled" : song;
  const artist = usePlayerStore((s) => (mixtape ? song : s.track?.artist));
  const upNext = usePlayerStore((s) => s.queue[0]);
  const reduced = useReducedMotion();
  const calm = useAppStore((s) => s.animationPreset === "minimal") || reduced;
  const { side, moved, turning, turnOver } = useSides(calm);
  const sideB = side === "B";
  useMet("side-b", sideB);
  // When the next song starts, its name stays on the label until the tape has turned away
  const label = useRef(upNext);
  if (!turning) label.current = upNext;
  const next = label.current;
  const box = useRef<HTMLDivElement>(null);
  const tapes = [useRef<SVGCircleElement>(null), useRef<SVGCircleElement>(null)];
  const hubs = [useRef<SVGGElement>(null), useRef<SVGGElement>(null)];
  const shown = useRef(-1);
  const turned = useRef([0, 0]);

  useFrames(box, (_now, seconds) => {
    const wanted = progressNow();
    if (shown.current < 0) shown.current = wanted;
    const gap = wanted - shown.current;
    // Small steps are the song playing. Larger ones wind the tape, like after a new song or a jump.
    const winding = Math.abs(gap) > 0.012;
    const step = winding && !calm ? Math.sign(gap) * Math.min(Math.abs(gap), WINDING * seconds) : gap;
    shown.current += step;
    const { left, right } = spools(shown.current);
    // Seen from behind, the reels have changed places and turn the other way
    const sizes = sideB ? [right, left] : [left, right];
    const { isPlaying, speed } = usePlayerStore.getState();
    const travel = calm ? 0 : winding ? Math.sign(step) * 22 * seconds : isPlaying ? PLAYING * speed * seconds : 0;
    sizes.forEach((size, i) => {
      tapes[i].current!.style.transform = `scale(${size.toFixed(4)})`;
      turned.current[i] = (turned.current[i] - ((sideB ? -1 : 1) * travel) / size) % (2 * Math.PI);
      hubs[i].current!.style.transform = `rotate(${turned.current[i].toFixed(3)}rad)`;
    });
    return winding;
  });

  return (
    <div ref={box} className="studio-cassette" data-side={side} data-moved={moved || undefined} data-turning={turning || undefined}>
      <svg viewBox="0 0 400 252" aria-hidden>
        <defs>
          <linearGradient id="studio-shell" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.3" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0.1" />
            <stop offset="1" stopColor="#fff" stopOpacity="0.17" />
          </linearGradient>
          <clipPath id="studio-inside"><rect x="8" y="8" width="384" height="236" rx="12" /></clipPath>
        </defs>
        <rect className="studio-cassette-back" x="2" y="2" width="396" height="248" rx="16" />
        <g clipPath="url(#studio-inside)">
          <path className="studio-cassette-strip" d="M40 160L28 232H372L360 160" />
          {[118, 282].map((x, i) => (
            <g key={x} transform={`translate(${x} 142)`}>
              <circle ref={tapes[i]} className="studio-spool" r="80" />
              <g ref={hubs[i]} className="studio-hub">
                <circle r="29" />
                {Array.from({ length: 6 }, (_, t) => <rect key={t} x="-3.5" y="-27" width="7" height="11" rx="1.5" transform={`rotate(${t * 60})`} />)}
                <circle className="studio-hub-hole" r="15" />
                <path className="studio-hub-mark" d="M0 -29V-33" />
              </g>
            </g>
          ))}
        </g>
        <rect x="2" y="2" width="396" height="248" rx="16" fill="url(#studio-shell)" />
        <path className="studio-cassette-foot" d="M88 250L98 208H302L312 250z" />
        {[126, 168, 232, 274].map((x) => <circle key={x} className="studio-cassette-hole" cx={x} cy="232" r={x === 168 || x === 232 ? 5 : 6.5} />)}
        {[[15, 15], [385, 15], [15, 237], [385, 237]].map(([x, y]) => (
          <g key={`${x} ${y}`} className="studio-cassette-screw"><circle cx={x} cy={y} r="5" /><path d={`M${x - 3} ${y - 2}l6 4`} /></g>
        ))}
      </svg>
      <div className="studio-cassette-label">
        {turnOver ? (
          <button type="button" aria-label={sideB ? "Turn the tape back" : "Turn the tape over to see what's up next"} onClick={turnOver}>{side}</button>
        ) : (
          <span aria-hidden>A</span>
        )}
        {sideB ? (
          <div className="min-w-0 flex-1">
            <p className="truncate">{next?.title ?? "Nothing is up next"}</p>
            <p className="truncate">{next ? `Up next, by ${next.artist}` : "Add songs to the queue"}</p>
          </div>
        ) : (
          <div className="min-w-0 flex-1">
            <p className="truncate">{title ?? "No song is playing"}</p>
            <p className="truncate">{artist ?? "Start one and the tape rolls"}</p>
          </div>
        )}
      </div>
    </div>
  );
}

function Keys() {
  const hasTrack = usePlayerStore((s) => s.track !== null);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const { togglePlay, previousTrack, nextTrack, seek } = usePlayerStore.getState();
  const stop = async () => {
    if (isPlaying) await togglePlay();
    await seek(0);
  };
  return (
    <div className="studio-tape-keys" role="group" aria-label="Tape controls">
      <button type="button" aria-label="Previous song" disabled={!hasTrack} onClick={() => void previousTrack()}><SkipBack /></button>
      <button type="button" aria-label="Stop and rewind" title="Stop and rewind" disabled={!hasTrack} onClick={() => void stop()}><Square /></button>
      <button type="button" aria-label={isPlaying ? "Pause" : "Play"} data-down={isPlaying || undefined} disabled={!hasTrack} onClick={() => void togglePlay()}>{isPlaying ? <Pause /> : <Play />}</button>
      <button type="button" aria-label="Next song" disabled={!hasTrack} onClick={() => void nextTrack()}><SkipForward /></button>
    </div>
  );
}

function Speaker() {
  const cone = useRef<HTMLElement>(null);
  const calm = useReducedMotion();
  const push = useRef(0);
  useFrames(cone, (_now, seconds) => {
    const level = calm ? 0 : currentLevel();
    push.current += (level - push.current) * Math.min(1, seconds * (level > push.current ? 45 : 12));
    cone.current!.style.transform = `scale(${(1 + push.current * 0.16).toFixed(3)})`;
  });
  return <div aria-hidden className="studio-speaker"><i ref={cone} /></div>;
}

/** The row of lights on top of the boombox. */
function Lights() {
  const row = useRef<HTMLDivElement>(null);
  const shown = useRef(0);
  useFrames(row, (_now, seconds) => {
    const level = Math.min(1, currentLevel() * 1.8);
    shown.current = Math.max(level, shown.current - seconds * 1.6);
    for (const [i, light] of [...row.current!.children].entries()) (light as HTMLElement).style.opacity = i < shown.current * LIGHTS ? "1" : "0.16";
  });
  return <div ref={row} aria-hidden className="studio-lights">{Array.from({ length: LIGHTS }, (_, i) => <i key={i} data-hot={i > LIGHTS - 4 || undefined} />)}</div>;
}
