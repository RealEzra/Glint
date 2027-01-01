import { type ReactNode, useEffect } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { QuieterVocals } from "@/components/effects/Vocals";
import { SliderRow, SwitchRow } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { useLyricLoop } from "@/hooks/useLyricLoop";
import { useEffectsWork } from "@/lib/effects/available";
import { CLIMB_FROM, lastSeconds, SHORTEST_LOOP_MS } from "@/lib/effects/controls";
import { useEffectPrefs } from "@/lib/effects/prefs";
import { MOODS } from "@/lib/local/effects";
import { MAX_SPEED, MIN_SPEED } from "@/lib/local/sound";
import { formatDuration } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useEffectsStore } from "@/store/effectsStore";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

const NUDGE_MS = 500;

/** The A–B loop of the song that plays, or nulls when there's none. */
function useLoop() {
  const id = usePlayerStore((s) => s.track?.id);
  const ours = useExtrasStore((s) => s.loopTrackId === id);
  const loopA = useExtrasStore((s) => (ours ? s.loopA : null));
  const loopB = useExtrasStore((s) => (ours ? s.loopB : null));
  return { loopA, loopB };
}

/** Repeats part of the song. Works with every player. */
function LoopEditor() {
  const track = usePlayerStore((s) => s.track);
  const progressMs = usePlayerStore((s) => s.progressMs);
  const { loopA, loopB } = useLoop();
  const { setLoopA, setLoopB, setLoop, clearLoop } = useExtrasStore.getState();
  const { seek } = usePlayerStore.getState();
  const lyricLoop = useLyricLoop();
  if (!track) return <p className="py-6 text-center text-sm text-muted-foreground">Play a song to repeat part of it.</p>;

  const { durationMs } = track;
  const part = (ms: number) => (durationMs > 0 ? Math.min(1, ms / durationMs) : 0);
  const loopLast = (seconds: number) => {
    const loop = lastSeconds(seconds, usePlayerStore.getState().progressMs);
    if (!loop) return;
    setLoop(track.id, loop.from, loop.to);
    void seek(loop.from);
  };
  const endHere = () => {
    if (loopA === null) return;
    setLoopB(track.id, progressMs);
    void seek(loopA);
  };
  return (
    <div className="space-y-3">
      <div className="flex h-9 items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{track.title}</p>
          <p className="text-xs text-muted-foreground tabular-nums">{formatDuration(progressMs)} / {formatDuration(durationMs)}</p>
        </div>
        {loopA !== null && <Button variant="ghost" size="sm" onClick={clearLoop}>Clear loop</Button>}
      </div>
      <div aria-hidden className="practice-line">
        {loopA !== null && (
          <span className="practice-loop" style={{ transform: `translateX(${part(loopA) * 100}%) scaleX(${Math.max(0.004, part((loopB ?? progressMs) - loopA))})` }} />
        )}
        <span className="practice-now" style={{ transform: `translateX(${part(progressMs) * 100}%)` }} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <LoopPoint name="A" does="Start" at={loopA} onSet={() => setLoopA(track.id, progressMs)} onMove={(ms) => setLoopA(track.id, ms)} most={loopB === null ? durationMs : loopB - SHORTEST_LOOP_MS - 1} />
        <LoopPoint name="B" does="End" at={loopB} disabled={loopA === null || progressMs <= loopA + SHORTEST_LOOP_MS} onSet={endHere} onMove={(ms) => setLoopB(track.id, ms)} least={(loopA ?? 0) + SHORTEST_LOOP_MS + 1} most={durationMs} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {[5, 10, 20].map((seconds) => (
          <Button key={seconds} variant="outline" size="sm" disabled={progressMs <= SHORTEST_LOOP_MS} onClick={() => loopLast(seconds)}>Last {seconds} seconds</Button>
        ))}
        {lyricLoop && <Button variant="outline" size="sm" onClick={lyricLoop.repeatVerse}>This verse</Button>}
      </div>
    </div>
  );
}

interface LoopPointProps {
  name: "A" | "B";
  does: string;
  at: number | null;
  disabled?: boolean;
  least?: number;
  most: number;
  onSet: () => void;
  onMove: (ms: number) => void;
}

function LoopPoint({ name, does, at, disabled, least = 0, most, onSet, onMove }: LoopPointProps) {
  const set = at !== null;
  const nudge = (by: number, icon: ReactNode) => {
    const to = Math.min(most, Math.max(least, (at ?? 0) + by));
    return (
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Move ${name} ${by < 0 ? "back" : "forward"} half a second`}
        title={by < 0 ? "Half a second earlier" : "Half a second later"}
        disabled={!set || to === at}
        onClick={() => onMove(to)}
      >
        {icon}
      </Button>
    );
  };
  return (
    <div className="space-y-1">
      <Button variant={set ? "default" : "outline"} className="w-full" disabled={disabled} onClick={onSet}>{does} here ({name})</Button>
      <div className="flex items-center justify-between">
        {nudge(-NUDGE_MS, <Minus />)}
        <span className="text-xs text-muted-foreground tabular-nums">{set ? `${formatDuration(at)}.${Math.floor((at % 1000) / 100)}` : "Not set"}</span>
        {nudge(NUDGE_MS, <Plus />)}
      </div>
    </div>
  );
}

/** Everything for learning or singing a song, wherever it's shown. Players other than Glint only get the loop. */
export function PracticeTools() {
  const localActive = usePlayerStore((s) => s.localActive);
  const works = useEffectsWork();
  return (
    <div className="space-y-4">
      {works && <div className="border-b pb-4"><QuieterVocals /></div>}
      <LoopEditor />
      {localActive && (
        <div className="space-y-4 border-t pt-4">
          <Speed />
          {works && <Pitch />}
          {works && <Climb />}
          {works && <MoodNote />}
        </div>
      )}
    </div>
  );
}

/** How fast Glint plays its own songs. */
export function Speed() {
  const speed = useAppStore((s) => s.playbackSpeed);
  const setSpeed = useAppStore((s) => s.setPlaybackSpeed);
  return (
    <WithReset name="speed" off={speed === 1} onReset={() => setSpeed(1)}>
      <SliderRow label="Speed" value={speed} shown={`${speed}×`} min={MIN_SPEED} max={MAX_SPEED} step={0.05} onChange={(v) => setSpeed(Math.round(v * 100) / 100)} />
    </WithReset>
  );
}

function WithReset({ name, off, onReset, children }: { name: string; off: boolean; onReset: () => void; children: ReactNode }) {
  return (
    <div className="flex items-end gap-3">
      <div className="min-w-0 flex-1">{children}</div>
      <Button variant="outline" size="sm" className="shrink-0" aria-label={`Normal ${name}`} disabled={off} onClick={onReset}><RotateCcw /> Normal</Button>
    </div>
  );
}

function pitchText(pitch: number): string {
  if (pitch === 0) return "Normal";
  const steps = Math.abs(pitch);
  return `${steps} half ${steps === 1 ? "step" : "steps"} ${pitch > 0 ? "higher" : "lower"}`;
}

/** Higher or lower without changing the speed, so a song fits someone's voice. */
export function Pitch() {
  const pitch = useEffectsStore((s) => s.effects.pitch);
  const setPitch = (next: number) => useEffectsStore.getState().setEffects({ pitch: next });
  return (
    <WithReset name="pitch" off={pitch === 0} onReset={() => setPitch(0)}>
      <SliderRow label="Pitch" value={pitch} shown={pitchText(pitch)} min={-12} max={12} step={1} onChange={setPitch} />
    </WithReset>
  );
}

function Climb() {
  const { loopB } = useLoop();
  const climbing = useEffectPrefs((s) => s.climbing);
  const setClimbing = useEffectPrefs((s) => s.setClimbing);
  const looping = loopB !== null;
  useEffect(() => {
    if (!looping) setClimbing(false);
  }, [looping, setClimbing]);
  if (!looping) return null;
  const change = (on: boolean) => {
    const { playbackSpeed, setPlaybackSpeed } = useAppStore.getState();
    if (on && playbackSpeed >= 1) setPlaybackSpeed(CLIMB_FROM);
    setClimbing(on);
  };
  return (
    <SwitchRow
      label="Speed up a little after each loop"
      desc={`Starts at ${CLIMB_FROM}× or your slower speed, and stops at normal speed.`}
      checked={climbing}
      onChange={change}
    />
  );
}

/** A mood can change the speed too, which would be puzzling next to a slider that says 1×. */
function MoodNote() {
  const tempo = useEffectsStore((s) => s.effects.tempo);
  const mood = useEffectsStore((s) => MOODS.find((m) => m.id === s.mood));
  if (tempo === 1 || !mood) return null;
  return (
    <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
      <span>{mood.label} is on and also plays songs at {tempo}×.</span>
      <Button variant="ghost" size="sm" onClick={() => useEffectsStore.getState().toggleMood(mood.id)}>Turn off</Button>
    </div>
  );
}
