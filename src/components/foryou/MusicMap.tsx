import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CassetteTape, ChevronDown, ListEnd, ListPlus, Loader2, Map as MapIcon, Play, RotateCcw, X } from "lucide-react";
import { tintStyle } from "@/components/foryou/tint";
import { useGameFocus } from "@/components/foryou/useGameFocus";
import { NameDialog } from "@/components/library/NameDialog";
import { LocalCover } from "@/components/library/LocalCover";
import { useMet } from "@/components/party/Met";
import { TapeEditor } from "@/components/tape/TapeEditor";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { addConstellation, type Constellation, constellationOf, extrasOf, isLoop, readConstellations, saveConstellations } from "@/lib/foryou/constellation";
import { type Point, ROUTES, songsAlong, type Star, starAt, starMap } from "@/lib/foryou/starMap";
import type { LocalTrack } from "@/lib/local/types";
import { useSummon } from "@/lib/party/summon";
import { isMainWindow } from "@/lib/runtime";
import { fillTape, type Mixtape, newTape, TAPE_MINUTES } from "@/lib/tape/mixtape";
import { useAppStore } from "@/store/appStore";
import { prepareSongs } from "@/store/djStore";
import { useLibraryStore } from "@/store/libraryStore";
import { nameSongs, useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { useTapeStore } from "@/store/tapeStore";
import { useAskedWindow } from "@/store/windowStore";

/** Shorter than this is a click on a star. */
const CLICK_PX = 8;
/** Points closer together than this add nothing to the line. */
const STEP_PX = 5;

/** Blue for calm songs, over violet, to warm colors for lively ones. */
const colorOf = (energy: number) => `hsl(${Math.round(215 + energy * 165) % 360} 90% ${72 - energy * 6}%)`;

interface Size {
  width: number;
  height: number;
}

function paint(canvas: HTMLCanvasElement, size: Size, stars: Star[], line: Point[], picked: Star[], hovered: Star | null, joined: Joined[]) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height } = size;
  const sharp = canvas.width / width;
  ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const at = ({ x, y }: Point): [number, number] => [x * width, (1 - y) * height];
  const chosen = new Set(picked);
  const some = stars.length > 3000 ? 0.7 : 1;
  for (const star of stars) {
    const [x, y] = at(star);
    const r = (1.3 + Math.min(2.6, Math.log2(1 + star.song.plays) * 0.55)) * some;
    ctx.globalAlpha = picked.length > 0 && !chosen.has(star) ? 0.35 : 0.9;
    ctx.fillStyle = colorOf(star.y);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    // Well-known songs glow a little
    if (star.song.plays >= 5) {
      ctx.globalAlpha *= 0.16;
      ctx.beginPath();
      ctx.arc(x, y, r * 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.lineCap = ctx.lineJoin = "round";
  const connect = (spots: [number, number][]) => {
    ctx.beginPath();
    spots.forEach((p, i) => (i === 0 ? ctx.moveTo(...p) : ctx.lineTo(...p)));
    ctx.stroke();
  };
  const trace = (points: Point[]) => connect(points.map(at));
  ctx.strokeStyle = ctx.fillStyle = "#cdd6ff";
  for (const { stars: own, has } of joined) {
    const spots = own.map(at);
    const extras = extrasOf(has, spots, width);
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;
    connect([...spots, spots[0]]);
    extras.forEach(connect);
    ctx.globalAlpha = 0.95;
    for (const [i, list] of [spots, ...extras].entries()) {
      for (const [x, y] of list) {
        ctx.beginPath();
        ctx.arc(x, y, i === 0 ? 2.6 : 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  if (line.length > 1) {
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    trace(line);
  }
  if (picked.length > 0) {
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 1.5;
    trace(picked);
    ctx.fillStyle = "#fff";
    for (const star of picked) {
      ctx.beginPath();
      ctx.arc(...at(star), 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const ring = (star: Star, r: number) => {
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(...at(star), r, 0, Math.PI * 2);
    ctx.stroke();
  };
  if (hovered) ring(hovered, 7);
}

/** A constellation with the stars it has today. Songs move a little as they're played. */
interface Joined extends Constellation {
  stars: Star[];
}

const isCoarse = () => window.matchMedia("(pointer: coarse)").matches;

/** A tape with these songs, on the shortest one that holds them all. */
function tapeOf(tracks: LocalTrack[]): Mixtape {
  const tape = newTape(Date.now(), crypto.randomUUID());
  const tries = TAPE_MINUTES.map((minutes) => ({ minutes, ...fillTape(tracks, minutes) }));
  const { minutes, sides } = tries.find((t) => t.left === 0) ?? tries[tries.length - 1];
  return { ...tape, minutes, sides };
}

const middleOf = (stars: Star[]) => (Math.min(...stars.map((s) => s.x)) + Math.max(...stars.map((s) => s.x))) / 2;

function Sky({ stars, onClose, onTape }: { stars: Star[]; onClose: () => void; onTape: (tape: Mixtape) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<Size>({ width: 800, height: 450 });
  const [line, setLine] = useState<Point[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [hovered, setHovered] = useState<Star | null>(null);
  /** The star that was tapped. A finger can't point, so its name stays, with what can be done with it. */
  const [tapped, setTapped] = useState<Star | null>(null);
  const [naming, setNaming] = useState(false);
  const playing = usePlayerStore((s) => (s.track ? s.localPlaying()?.path ?? null : null));
  const [coarse] = useState(isCoarse);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const aspect = size.width / size.height;
  const picked = useMemo(() => (line.length > 1 ? songsAlong(stars, line, aspect) : []), [stars, line, aspect]);
  const on = useMemo(() => stars.find((s) => s.song.track.path === playing) ?? null, [stars, playing]);
  const surprises = useAppStore((s) => s.surprises);
  const [sky, setSky] = useState(readConstellations);
  const joined = useMemo((): Joined[] => {
    if (!surprises || sky.length === 0) return [];
    const known = new Map(stars.map((s) => [s.song.track.path, s]));
    // With songs that left the library it may be too small to see
    return sky.map((c) => ({ ...c, stars: c.paths.flatMap((p) => known.get(p) ?? []) })).filter((c) => c.stars.length > 2);
  }, [surprises, sky, stars]);
  useMet("constellation", joined.length > 0);
  /** Songs that were drawn around stay joined. */
  const join = (loop: Point[], keep: boolean) => {
    const made = surprises && isLoop(loop, aspect) ? constellationOf(loop, songsAlong(stars, loop, aspect), stars) : null;
    if (!made) return;
    const more = addConstellation(sky, made);
    setSky(more);
    if (keep) saveConstellations(more);
  };
  const forget = (name: string) => {
    const fewer = sky.filter((c) => c.name !== name);
    setSky(fewer);
    saveConstellations(fewer);
  };
  useSummon("constellation", () => {
    const most = stars.reduce((a, b) => (b.song.plays > a.song.plays ? b : a));
    const middle = { x: Math.max(0.25, Math.min(0.75, most.x)), y: Math.max(0.3, Math.min(0.6, most.y)) };
    join(Array.from({ length: 25 }, (_, i) => ({ x: middle.x + (Math.cos((i * Math.PI) / 12) * 0.28) / aspect, y: middle.y + Math.sin((i * Math.PI) / 12) * 0.28 })), false);
  });
  const began = useRef<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const el = canvas.current!;
    const fit = () => {
      const { clientWidth: width, clientHeight: height } = el;
      if (!width || !height) return;
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round(width * sharp);
      el.height = Math.round(height * sharp);
      setSize({ width, height });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (canvas.current) paint(canvas.current, size, stars, line, picked, hovered ?? tapped, joined);
  }, [size, stars, line, picked, hovered, tapped, joined]);

  const pointOf = (e: React.PointerEvent): Point => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)), y: Math.max(0, Math.min(1, 1 - (e.clientY - box.top) / box.height)) };
  };
  const tracks = picked.map((s) => s.song.track);
  // The song that's on plays to its end, and the line comes after it
  const goesOn = tracks.length > 1 && tracks[0].path === playing;
  const coming = goesOn ? tracks.slice(1) : tracks;
  const play = () => {
    const player = usePlayerStore.getState();
    if (goesOn) {
      player.clearQueue();
      void player.queueLocalTracks(coming, "end");
    } else void player.playLocalTracks(tracks, { startIndex: 0, shuffle: false });
    onClose();
  };
  const queue = async (tracks: LocalTrack[]) => {
    if (await usePlayerStore.getState().queueLocalTracks(tracks, "end")) useMessageStore.getState().show(`Added ${nameSongs(tracks)} to the queue`);
  };
  const shown = drawing ? null : hovered ?? tapped;
  const canTouch = shown !== null && shown === tapped;

  return (
    <>
      <div className="fy-sky">
        <canvas
          ref={canvas}
          role="img"
          aria-label={`${stars.length} songs as stars. The ways below the map do the same as drawing a line.`}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            began.current = { x: e.clientX, y: e.clientY };
            setTapped(null);
            setDrawing(true);
            setLine([pointOf(e)]);
          }}
          onPointerMove={(e) => {
            const point = pointOf(e);
            if (!drawing) return setHovered(e.pointerType === "mouse" ? starAt(stars, point, aspect) : null);
            const last = line[line.length - 1];
            if (last && Math.hypot((point.x - last.x) * size.width, (point.y - last.y) * size.height) >= STEP_PX) setLine([...line, point]);
          }}
          onPointerUp={(e) => {
            setDrawing(false);
            const from = began.current;
            began.current = null;
            if (!from || Math.hypot(e.clientX - from.x, e.clientY - from.y) > CLICK_PX || line.length > 4) return join(line, true);
            setLine([]);
            const star = starAt(stars, pointOf(e), aspect, e.pointerType === "mouse" ? 0.05 : 0.09);
            // Where there's no star, the way there begins at the song that's on
            if (!star && on) return setLine([on, pointOf(e)]);
            if (e.pointerType !== "mouse") return setTapped(star);
            setHovered(star);
            if (star) void usePlayerStore.getState().playLocalTracks([star.song.track]);
          }}
          onPointerCancel={() => (setDrawing(false), setLine([]))}
          onPointerLeave={() => setHovered(null)}
        />
        {on && <span aria-hidden className="fy-sky-now" data-plays={isPlaying} style={{ left: `${on.x * 100}%`, top: `${(1 - on.y) * 100}%` }} />}
        {!drawing && joined.map((c) => (
          <DropdownMenu key={c.name}>
            <DropdownMenuTrigger asChild>
              <button type="button" className="fy-sky-joined" style={{ left: `clamp(4.5rem, ${middleOf(c.stars) * 100}%, calc(100% - 4.5rem))`, top: `min(${(1 - Math.min(...c.stars.map((s) => s.y))) * 100}% + 1.1rem, 100% - 1.1rem)` }}>{c.name}</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center">
              <DropdownMenuItem onSelect={() => (void usePlayerStore.getState().playLocalTracks(c.stars.map((s) => s.song.track), { startIndex: 0, shuffle: false }), onClose())}><Play /> Play its songs</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => forget(c.name)}><X /> Let it go</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ))}
        <span aria-hidden className="fy-sky-name left-3 top-2">Lively</span>
        <span aria-hidden className="fy-sky-name bottom-2 left-3">Calm and slow</span>
        <span aria-hidden className="fy-sky-name bottom-2 right-3">Fast</span>
        {shown && (
          <div aria-hidden={!canTouch} data-tapped={canTouch || undefined} className="fy-sky-song" style={{ left: `clamp(7.75rem, ${shown.x * 100}%, calc(100% - 7.75rem))`, top: `${(1 - shown.y) * 100}%`, transform: `translate(-50%, ${shown.y > 0.8 ? "0.9rem" : "calc(-100% - 0.9rem)"})` }}>
            <LocalCover track={shown.song.track} className="h-9 w-9 rounded-md" />
            <span className="min-w-0"><b className="block truncate">{shown.song.track.title}</b><span className="block truncate opacity-80">{shown.song.track.artist} · {Math.round(shown.song.bpm!)} BPM</span></span>
            {canTouch && (
              <span className="flex w-full gap-2">
                <button type="button" className="fy-button flex-1" aria-label={`Play ${shown.song.track.title}`} onClick={() => void usePlayerStore.getState().playLocalTracks([shown.song.track])}><Play className="fill-current" /> Play</button>
                <button type="button" className="fy-button-soft flex-1" aria-label={`Add ${shown.song.track.title} to the queue`} onClick={() => void queue([shown.song.track])}><ListEnd /> Queue</button>
              </span>
            )}
          </div>
        )}
        {line.length === 0 && !shown && joined.length === 0 && <p aria-hidden className="fy-sky-hint">{on ? `Draw a line, or ${coarse ? "tap" : "click"} where the music should go` : coarse ? "Draw a line, or tap a star" : "Draw a line, or click a star to play it"}</p>}
      </div>
      <div className="fy-sky-row">
        {ROUTES.map(({ id, label, line: route }) => <button key={id} type="button" className="fy-chip" onClick={() => (setTapped(null), setLine(route))}>{label}</button>)}
        <div className="fy-sky-do">
          {line.length > 1 && <button type="button" className="fy-button-soft" onClick={() => setLine([])}><RotateCcw /> Start over</button>}
          <button type="button" className="fy-button-soft" disabled={tracks.length === 0} onClick={() => void queue(coming)}><ListEnd /> Add to queue</button>
          {tracks.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button type="button" className="fy-button-soft">Keep <ChevronDown /></button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => onTape(tapeOf(tracks))}><CassetteTape /> Put on a mixtape</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => window.setTimeout(() => setNaming(true))}><ListPlus /> Save as playlist</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <button type="button" className="fy-button" disabled={tracks.length === 0} onClick={play}><Play className="fill-current" /> Play {tracks.length === 0 ? "them" : goesOn ? `${nameSongs(coming)} after this one` : nameSongs(tracks)}</button>
        </div>
      </div>
      <p role="status" className="sr-only">{!drawing && tracks.length > 0 && `${nameSongs(tracks)} on this line`}</p>
      {!drawing && picked.length > 0 && (
        <ol aria-label="Songs on your line" className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
          {picked.map(({ song }) => <li key={song.track.path} className="max-w-52 truncate rounded-full bg-white/12 px-2.5 py-1 text-xs">{song.track.title}</li>)}
        </ol>
      )}
      {!drawing && line.length > 1 && picked.length === 0 && <p className="text-sm opacity-90">There are no songs near that line. Try another way.</p>}
      {naming && (
        <NameDialog
          title="Save as playlist"
          initial="From the music map"
          action="Save"
          onSubmit={(name) => useLibraryStore.getState().createPlaylist(name, tracks) && useMessageStore.getState().show(`Saved as “${name}”`)}
          onClose={() => setNaming(false)}
        />
      )}
    </>
  );
}

function MusicMap({ onClose, onTape }: { onClose: () => void; onTape: (tape: Mixtape) => void }) {
  const [coarse] = useState(isCoarse);
  const [found, setFound] = useState<{ stars: Star[]; all: number } | null>(null);
  useEffect(() => {
    let here = true;
    void prepareSongs().then(({ songs }) => here && setFound({ stars: starMap(songs), all: songs.length }));
    return () => void (here = false);
  }, []);
  const toSound = () => {
    onClose();
    useAppStore.getState().navigate({ type: "settings", tab: "sound" });
  };
  const missing = found ? found.all - found.stars.length : 0;
  return (
    <>
      <div className="pr-9">
        <h2 className="text-lg font-bold">Music map</h2>
        <p className="text-sm opacity-85">
          Each star is a song. Draw a line, and the songs along it become your queue. {coarse ? "Tap a star to see its name." : "Click a star to play it."}
          {found && found.stars.length > 0 && missing > 0 && ` ${missing.toLocaleString()} ${missing === 1 ? "song isn't" : "songs aren't"} here, because their tempo isn't known.`}
          {found && missing > 0 && isMainWindow() && <> <button type="button" className="cursor-pointer underline underline-offset-2" onClick={toSound}>Find it in Settings</button></>}
        </p>
      </div>
      {!found ? (
        <p role="status" className="flex flex-1 items-center justify-center gap-2 py-20 text-sm"><Loader2 className="h-5 w-5 animate-spin" /> Looking at the sky…</p>
      ) : found.stars.length < 3 ? (
        <p className="py-16 text-center text-sm">{isMainWindow() ? "Glint doesn't know the tempo of your songs yet. Let it listen through your library in Settings > Sound, and the sky fills up." : "The tempo of your songs isn't known yet. They need a BPM in their files to show up here."}</p>
      ) : <Sky stars={found.stars} onClose={onClose} onTape={onTape} />}
    </>
  );
}

export function MusicMapCard() {
  const [open, setOpen] = useState(false);
  const [tape, setTape] = useState<Mixtape | null>(null);
  const focus = useGameFocus();
  useAskedWindow({ map: () => setOpen(true) });
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="fy-card fy-game-card" style={tintStyle(null, "blue")}>
        <MapIcon aria-hidden className="fy-game-icon" />
        <span className="relative min-w-0 text-left">
          <span className="block text-lg font-bold">Music map</span>
          <span className="block text-sm opacity-90">Your songs as stars. Draw a line, and it becomes a queue.</span>
        </span>
      </button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="fy-card fy-game fy-night flex max-h-[calc(100dvh-2rem)] max-w-5xl flex-col gap-4 border-0 outline-none" {...focus} onKeyDown={(e) => !e.ctrlKey && !e.metaKey && e.stopPropagation()}>
            <DialogTitle className="sr-only">Music map</DialogTitle>
            <DialogDescription className="sr-only">Your songs by tempo and energy.</DialogDescription>
            <MusicMap
              onClose={() => setOpen(false)}
              onTape={(filled) => {
                // A draft from the start, so it isn't lost if nobody saves it
                useTapeStore.getState().keepDraft(filled);
                setOpen(false);
                setTape(filled);
              }}
            />
          </DialogContent>
        </Dialog>
      )}
      {tape && <TapeEditor start={tape} onClose={() => setTape(null)} onReopen={setTape} />}
    </>
  );
}
