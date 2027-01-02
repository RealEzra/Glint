import { useEffect, useState } from "react";
import { AlarmClock, Moon } from "lucide-react";
import { SettingRow, SliderRow, SwitchRow } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { clockText, DAY_NAMES, daysText, MIN_VOLUME, whenText } from "@/lib/alarm/alarm";
import { type WakeInfo, wakeNote } from "@/lib/alarm/wake";
import type { Lights } from "@/lib/lights/lights";
import { invoke } from "@/lib/native";
import { hasDesktopPages } from "@/lib/runtime";
import { cn } from "@/lib/utils";
import { canWake, startAlarm, useAlarmStore } from "@/store/alarmStore";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";
import { useServerStore } from "@/store/serverStore";
import { useAskedWindow } from "@/store/windowStore";

/** The alarm on every page: its window, and what shows while it rings. */
export function AlarmHost() {
  const [open, setOpen] = useState(false);
  useAskedWindow({ alarm: () => setOpen(true) });
  useEffect(() => (canWake() ? startAlarm() : undefined), []);
  const kind = useAlarmStore((s) => s.ringing.kind);
  // The one that rings is more important
  useEffect(() => {
    if (kind === "ringing") setOpen(false);
  }, [kind]);
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Alarm</DialogTitle>
            <DialogDescription>Wakes you up with your own music. It starts very quietly.</DialogDescription>
          </DialogHeader>
          <AlarmOptions />
        </DialogContent>
      </Dialog>
      <RingingDialog />
      <SnoozeNote />
    </>
  );
}

const SELECT = "h-9 max-w-56 min-w-0 truncate rounded-lg border border-border bg-background px-2 text-sm";
/** From Monday to Sunday. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

function AlarmOptions() {
  const alarm = useAlarmStore((s) => s.alarm);
  const missedAt = useAlarmStore((s) => s.missedAt);
  const snoozing = useAlarmStore((s) => s.ringing.kind === "snoozing");
  const change = useAlarmStore((s) => s.change);
  const tryOut = useAlarmStore((s) => s.tryOut);
  const playlists = useLibraryStore((s) => s.playlists);
  const hasSongs = useLibraryStore((s) => s.tracks.length > 0);
  const hasServer = useServerStore((s) => s.server !== null);
  const hasLights = useHasLights();
  const now = useMinute();
  const { on, at, days, music, volume, nextAt } = alarm;
  const time = `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`;
  const gone = music !== "last" && music !== "favorites" && !playlists.some((p) => p.id === music);

  if (!hasSongs && !hasServer) {
    return <p className="text-sm text-muted-foreground">The alarm plays your own songs. Add a music folder or a music server first.</p>;
  }
  return (
    <div className="space-y-5">
      {missedAt !== null && (
        <p role="status" className="rounded-xl border border-destructive/50 bg-destructive/10 px-3.5 py-2.5 text-sm">
          The alarm {whenText(missedAt, now).replace(/^today /, "")} didn't ring. The computer was asleep, or Glint wasn't open.
        </p>
      )}
      <div>
        <div className="flex items-center justify-between gap-4">
          <input
            type="time"
            aria-label="Time"
            required
            value={time}
            onChange={(e) => {
              const [hours, minutes] = e.target.value.split(":").map(Number);
              // Empty while someone types
              if (Number.isFinite(hours) && Number.isFinite(minutes)) change({ at: hours * 60 + minutes });
            }}
            className="min-w-0 rounded-lg border border-border bg-background px-3 py-1.5 text-3xl font-bold tabular-nums [&::-webkit-calendar-picker-indicator]:hidden"
          />
          <Switch aria-label="Alarm" checked={on} onCheckedChange={(next) => change({ on: next })} />
        </div>
        <p className="mt-2 text-xs text-muted-foreground" role="status">
          {on && nextAt !== null ? `Rings ${whenText(nextAt, now)}. ${days.length > 0 ? `Repeats ${daysText(days)}.` : "Only once."}` : "It's off."}
        </p>
      </div>
      <div role="group" aria-label="Days" className="grid grid-cols-7 gap-1.5">
        {WEEK.map((day) => (
          <button
            key={day}
            type="button"
            aria-label={DAY_NAMES[day]}
            aria-pressed={days.includes(day)}
            onClick={() => change({ days: days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort() })}
            className={cn(
              "h-9 cursor-pointer rounded-full! border text-xs font-medium transition-colors",
              days.includes(day) ? "border-primary bg-primary/12 text-foreground ring-1 ring-primary/40" : "border-border/70 text-muted-foreground hover:bg-accent/60 hover:text-foreground"
            )}
          >
            {DAY_NAMES[day].slice(0, 2)}
          </button>
        ))}
      </div>
      <SettingRow label="Music">
        <select aria-label="Music" value={music} onChange={(e) => change({ music: e.target.value })} className={SELECT}>
          <option value="last">What played last</option>
          <option value="favorites">Favorites</option>
          {gone && <option value={music}>A deleted playlist</option>}
          {playlists.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </SettingRow>
      {gone && <p className="-mt-3 text-xs text-destructive">Pick something else, or bells wake you up.</p>}
      {music !== "last" && <SwitchRow label="Shuffle" checked={alarm.shuffle} onChange={(shuffle) => change({ shuffle })} />}
      <div className="space-y-1.5">
        <SliderRow label="Loudest it gets" value={volume} shown={`${volume}%`} min={MIN_VOLUME} max={100} step={5} onChange={(v) => change({ volume: v })} />
        <p className="text-xs text-muted-foreground">It gets there after 10 minutes. The computer's own volume counts too.</p>
      </div>
      {hasLights && <SwitchRow label="Lights" desc="They get brighter along with the music." checked={alarm.lights} onChange={(lights) => change({ lights })} />}
      <div className="flex items-end justify-between gap-4 border-t border-border/60 pt-4">
        <WakeNote />
        <Button variant="outline" size="sm" className="shrink-0" disabled={snoozing} onClick={tryOut}>Try it</Button>
      </div>
    </div>
  );
}

/** Whether a sleeping computer wakes up for it, which the power plan decides. */
function WakeNote() {
  const info = useWakeInfo();
  const { title, text, canChange } = wakeNote(info);
  return (
    <div className="min-w-0 space-y-2 text-xs text-muted-foreground">
      <p><strong className="font-semibold text-foreground">{title}</strong> {text}</p>
      {canChange && <Button variant="outline" size="sm" onClick={() => void invoke("open_wake_settings").catch(() => {})}>Open power options</Button>}
    </div>
  );
}

/** Looks again when someone comes back from the power options. */
function useWakeInfo(): WakeInfo {
  const [info, setInfo] = useState<WakeInfo>({ pluggedIn: null, onBattery: null });
  useEffect(() => {
    if (!hasDesktopPages()) return;
    const look = () => void invoke<WakeInfo | null>("get_wake_info").then((next) => next && setInfo(next)).catch(() => {});
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, []);
  return info;
}

function RingingDialog() {
  const ringing = useAlarmStore((s) => s.ringing.kind === "ringing");
  const { snooze, stop, keepPlaying } = useAlarmStore.getState();
  const track = usePlayerStore((s) => (s.localActive ? s.track : null));
  const now = useMinute();
  return (
    <Dialog open={ringing}>
      {/* Someone half asleep can't close it by accident, and Escape only snoozes */}
      <DialogContent
        className="max-w-sm gap-5 text-center [&>button:last-child]:hidden"
        aria-describedby={undefined}
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          snooze();
        }}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <div className="pt-2">
          <DialogTitle className="text-6xl font-extrabold tabular-nums tracking-tight">{clockText(now)}</DialogTitle>
          <p className="mt-3 truncate text-sm text-muted-foreground">{track ? `${track.title} · ${track.artist}` : "Good morning"}</p>
        </div>
        <div className="grid gap-2.5">
          <Button className="h-14 text-base" onClick={snooze}><Moon /> Snooze for 9 minutes</Button>
          <Button variant="secondary" className="h-14 text-base" onClick={stop}>Stop</Button>
          {track && <Button variant="ghost" size="sm" onClick={keepPlaying}>I'm up, keep the music on</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** While it waits, so it can still be stopped. */
function SnoozeNote() {
  const until = useAlarmStore((s) => (s.ringing.kind === "snoozing" ? s.ringing.until : null));
  const stop = useAlarmStore((s) => s.stop);
  if (until === null) return null;
  return (
    <div role="status" className="toast-anim fixed left-1/2 top-[calc(0.75rem+var(--safe-top,0px))] z-[70] flex -translate-x-1/2 items-center gap-3 rounded-2xl border bg-popover py-1.5 pl-4 pr-1.5 text-sm text-popover-foreground shadow-xl">
      <AlarmClock aria-hidden className="h-4 w-4 text-primary" />
      <span className="whitespace-nowrap">Rings again at {clockText(until)}</span>
      <Button variant="secondary" size="sm" className="rounded-full" onClick={stop}>Stop</Button>
    </div>
  );
}

/** The time, new every few seconds. */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/** Lights that follow the music right now. Without them there's nothing to choose. */
function useHasLights(): boolean {
  const [has, setHas] = useState(false);
  useEffect(() => {
    if (!hasDesktopPages()) return;
    void invoke<Lights>("get_lights").then((l) => setHas(l.enabled && l.devices.some((d) => d.on))).catch(() => {});
  }, []);
  return has;
}
