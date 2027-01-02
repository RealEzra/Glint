import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Play, Spline } from "lucide-react";
import { EveningCurve } from "@/components/foryou/EveningCurve";
import { tintStyle } from "@/components/foryou/tint";
import { useGameFocus } from "@/components/foryou/useGameFocus";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { type Curve, firstBedtime, minutesUntil, SHAPES, SHORTEST_MINUTES } from "@/lib/foryou/evening";
import { type DjSong, planMinutes, planQueue } from "@/lib/foryou/smartDj";
import { count } from "@/lib/history/yearReview";
import { keep } from "@/lib/keep";
import { prepareSongs, useDjStore } from "@/store/djStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useMessageStore } from "@/store/messageStore";

const BEDTIME_KEY = "glint_bedtime";
/** With fewer songs that say how lively they are, the line means little. */
const KNOWN_PART = 0.3;
const ENOUGH_SONGS = 12;

function Evening({ onClose }: { onClose: () => void }) {
  const [songs, setSongs] = useState<DjSong[] | null>(null);
  useEffect(() => {
    let here = true;
    void prepareSongs().then(({ songs }) => here && setSongs(songs));
    return () => void (here = false);
  }, []);
  const [from, setFrom] = useState(Date.now);
  const [until, setUntil] = useState(() => firstBedtime(new Date(), localStorage.getItem(BEDTIME_KEY)));
  const [stops, setStops] = useState(true);
  const [curve, setCurve] = useState<Curve>(SHAPES[0].curve);
  /** The line the songs are for. They're picked when the pointer lets go. */
  const [drawn, setDrawn] = useState<Curve>(curve);
  const [touched, setTouched] = useState(false);
  const seed = useRef(Math.floor(Math.random() * 1e9));
  // It begins when it's played, and not when this was opened
  useEffect(() => {
    const timer = window.setInterval(() => setFrom(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const minutes = minutesUntil(new Date(from), until) ?? SHORTEST_MINUTES;
  const request = useMemo(() => ({ arc: "steady" as const, curve: drawn, minutes, seed: seed.current, now: from }), [drawn, minutes, from]);
  const plan = useMemo(() => (songs ? planQueue(songs, request) : []), [songs, request]);
  const dots = useMemo(() => {
    let at = 0;
    return plan.map((song) => {
      const part = at / minutes;
      at += planMinutes([song]);
      return { part, energy: song.energy, title: song.track.title };
    });
  }, [plan, minutes]);
  const known = songs ? songs.filter((s) => s.energyKnown).length / Math.max(1, songs.length) : 1;
  const short = plan.length > 0 && planMinutes(plan) < minutes - 10;

  const play = async () => {
    keep(BEDTIME_KEY, until);
    onClose();
    await useDjStore.getState().playEvening(request, plan);
    if (stops) useExtrasStore.getState().setSleepMinutes(minutes);
    useMessageStore.getState().show(stops ? "Your evening plays, and the music stops at bedtime" : "Your evening plays. You can draw on it in Up next.");
  };
  return (
    <>
      <div className="pr-9">
        <h2 className="text-lg font-bold">Draw the evening</h2>
        <p className="text-sm opacity-85">Draw how lively it should be from now until bedtime. Each dot is a song.</p>
      </div>
      <EveningCurve
        curve={curve} from={from} minutes={minutes} dots={dots}
        onDraw={(next, done) => {
          setTouched(true);
          setCurve(next);
          if (done) setDrawn(next);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        {SHAPES.map((s) => <button key={s.id} type="button" className="fy-chip" aria-pressed={curve === s.curve} onClick={() => (setCurve(s.curve), setDrawn(s.curve))}>{s.label}</button>)}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <label className="flex items-center gap-2 text-sm font-medium">Until <input type="time" className="fy-field evening-until" value={until} onChange={(e) => e.target.value && setUntil(e.target.value)} /></label>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium"><Switch aria-label="The music stops then" checked={stops} onCheckedChange={setStops} /> The music stops then</label>
        <button type="button" className="fy-button fy-button-big ml-auto max-sm:w-full" disabled={plan.length === 0} onClick={() => void play()}>{songs ? <Play className="fill-current" /> : <Loader2 className="animate-spin" />} Play the evening</button>
      </div>
      <p role="status" className="text-sm opacity-85">
        {!songs ? "Looking through your songs" : `${count(plan.length, "song")}${plan.length > 0 ? `, from “${plan[0].track.title}” to “${plan[plan.length - 1].track.title}”` : ""}.`}
        {songs && short && " You have no more songs for a longer evening."}
        {songs && known < KNOWN_PART && " Most of your songs have no tempo or genre, so they may not follow the line well."}
        {songs && !touched && " You can change the line while it plays, in Up next."}
      </p>
    </>
  );
}

export function DrawEveningCard({ songs }: { songs: number }) {
  const [open, setOpen] = useState(false);
  const focus = useGameFocus();
  if (songs < ENOUGH_SONGS) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="fy-card fy-game-card" style={tintStyle(null, "rose")}>
        <Spline aria-hidden className="fy-game-icon" />
        <span className="relative min-w-0 text-left">
          <span className="block text-lg font-bold">Draw the evening</span>
          <span className="block text-sm opacity-90">One line from now until bedtime, and your songs follow it.</span>
        </span>
      </button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="fy-card fy-game fy-night flex max-h-[calc(100dvh-2rem)] max-w-3xl flex-col gap-4 overflow-y-auto border-0 outline-none" {...focus} onKeyDown={(e) => !e.ctrlKey && !e.metaKey && e.stopPropagation()}>
            <DialogTitle className="sr-only">Draw the evening</DialogTitle>
            <DialogDescription className="sr-only">A line for how lively the music should be until bedtime.</DialogDescription>
            <Evening onClose={() => setOpen(false)} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
