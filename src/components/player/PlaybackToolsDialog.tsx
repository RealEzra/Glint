import { Clock, Gauge, Moon, Pause, Play, Repeat, RotateCcw, Timer } from "lucide-react";
import { InPanel } from "@/components/settings/controls";
import { SpeedOption } from "@/components/settings/SoundOptions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDuration } from "@/lib/utils";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

interface PlaybackToolsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PlaybackToolsDialog({ open, onOpenChange }: PlaybackToolsDialogProps) {
  const track = usePlayerStore((s) => s.track);
  const progressMs = usePlayerStore((s) => s.progressMs);
  const localActive = usePlayerStore((s) => s.localActive);

  const sleepEndsAt = useExtrasStore((s) => s.sleepEndsAt);
  const sleepEndOfTrack = useExtrasStore((s) => s.sleepEndOfTrack);
  const setSleepMinutes = useExtrasStore((s) => s.setSleepMinutes);
  const setSleepEndOfTrack = useExtrasStore((s) => s.setSleepEndOfTrack);
  const cancelSleepTimer = useExtrasStore((s) => s.cancelSleepTimer);

  const loopTrackId = useExtrasStore((s) => s.loopTrackId);
  const loopA = useExtrasStore((s) => s.loopA);
  const loopB = useExtrasStore((s) => s.loopB);
  const setLoopA = useExtrasStore((s) => s.setLoopA);
  const setLoopB = useExtrasStore((s) => s.setLoopB);
  const clearLoop = useExtrasStore((s) => s.clearLoop);

  const pomodoroMode = useExtrasStore((s) => s.pomodoroMode);
  const pomodoroRemainingSec = useExtrasStore((s) => s.pomodoroRemainingSec);
  const pomodoroRunning = useExtrasStore((s) => s.pomodoroRunning);
  const pomodoroAutoPause = useExtrasStore((s) => s.pomodoroAutoPause);
  const setPomodoroPreset = useExtrasStore((s) => s.setPomodoroPreset);
  const togglePomodoro = useExtrasStore((s) => s.togglePomodoro);
  const resetPomodoro = useExtrasStore((s) => s.resetPomodoro);
  const setPomodoroAutoPause = useExtrasStore((s) => s.setPomodoroAutoPause);

  const sleepRemainingMs = sleepEndsAt ? Math.max(0, sleepEndsAt - Date.now()) : 0;
  const isLoopForCurrent = Boolean(track && loopTrackId === track.id);
  const pomoMin = Math.floor(pomodoroRemainingSec / 60);
  const pomoSec = pomodoroRemainingSec % 60;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Playback tools</DialogTitle>
          <DialogDescription>Stop the music later, repeat part of a song, change its speed, or time your focus.</DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="sleep" className="mt-2">
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="sleep"><Moon className="mr-1.5 h-3.5 w-3.5" />Sleep</TabsTrigger>
            <TabsTrigger value="loop"><Repeat className="mr-1.5 h-3.5 w-3.5" />Loop</TabsTrigger>
            <TabsTrigger value="speed"><Gauge className="mr-1.5 h-3.5 w-3.5" />Speed</TabsTrigger>
            <TabsTrigger value="focus"><Timer className="mr-1.5 h-3.5 w-3.5" />Focus</TabsTrigger>
          </TabsList>

          <TabsContent value="sleep" className="space-y-4 pt-2">
            {(sleepEndsAt || sleepEndOfTrack) && (
              <div className="flex items-center justify-between rounded-xl border border-primary/40 bg-primary/10 px-3.5 py-2.5 text-sm">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-primary" />
                  <span className="font-medium">
                    {sleepEndOfTrack ? "Pausing at end of track" : `Pausing in ${formatDuration(sleepRemainingMs)}`}
                  </span>
                </div>
                <Button variant="ghost" size="sm" onClick={cancelSleepTimer}>Cancel</Button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              {[15, 30, 45, 60].map((mins) => (
                <Button key={mins} variant="outline" onClick={() => setSleepMinutes(mins)}>
                  {mins} minutes
                </Button>
              ))}
            </div>
            <Button variant="secondary" className="w-full" onClick={setSleepEndOfTrack}>
              Pause at End of Current Track
            </Button>
          </TabsContent>

          <TabsContent value="loop" className="space-y-4 pt-2">
            {!track ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Play a track to set an A–B loop.</p>
            ) : (
              <>
                <div className="rounded-xl border bg-muted/40 p-3.5 text-sm space-y-1">
                  <p className="truncate font-medium">{track.title}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Current: {formatDuration(progressMs)} / {formatDuration(track.durationMs)}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <Button variant={isLoopForCurrent && loopA !== null ? "default" : "outline"} onClick={() => setLoopA(track.id, progressMs)}>
                    Set A ({isLoopForCurrent && loopA !== null ? formatDuration(loopA) : "--:--"})
                  </Button>
                  <Button variant={isLoopForCurrent && loopB !== null ? "default" : "outline"} disabled={!isLoopForCurrent || loopA === null} onClick={() => setLoopB(track.id, progressMs)}>
                    Set B ({isLoopForCurrent && loopB !== null ? formatDuration(loopB) : "--:--"})
                  </Button>
                </div>
                {isLoopForCurrent && loopA !== null && loopB !== null && (
                  <div className="flex items-center justify-between rounded-xl border border-primary/40 bg-primary/10 px-3.5 py-2 text-xs">
                    <span className="font-medium text-primary">Looping {formatDuration(loopA)} → {formatDuration(loopB)}</span>
                    <Button variant="ghost" size="sm" onClick={clearLoop}>Clear</Button>
                  </div>
                )}
              </>
            )}
          </TabsContent>

          <TabsContent value="speed" className="space-y-4 pt-2">
            {localActive ? <InPanel.Provider value><SpeedOption /></InPanel.Provider> : (
              <p className="py-6 text-center text-sm text-muted-foreground">Play a song from your library to change its speed. Other apps control their own.</p>
            )}
          </TabsContent>

          <TabsContent value="focus" className="space-y-4 pt-2">
            <div className="flex flex-col items-center justify-center rounded-2xl border bg-muted/30 py-6 space-y-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                {pomodoroMode === "focus" ? "Focus session" : "Break time"}
              </span>
              <div className="text-4xl font-bold tabular-nums tracking-tight">
                {pomoMin.toString().padStart(2, "0")}:{pomoSec.toString().padStart(2, "0")}
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" className="rounded-full px-5" onClick={togglePomodoro}>
                  {pomodoroRunning ? <><Pause className="h-3.5 w-3.5 fill-current" /> Pause</> : <><Play className="h-3.5 w-3.5 fill-current" /> Start</>}
                </Button>
                <Button title="Reset timer" variant="outline" size="icon-sm" className="rounded-full" onClick={resetPomodoro}>
                  <RotateCcw className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Button variant="outline" size="sm" onClick={() => setPomodoroPreset(25, "focus")}>25m Focus</Button>
              <Button variant="outline" size="sm" onClick={() => setPomodoroPreset(50, "focus")}>50m Deep</Button>
              <Button variant="outline" size="sm" onClick={() => setPomodoroPreset(5, "break")}>5m Break</Button>
            </div>
            <div className="flex items-center justify-between pt-1">
              <div>
                <p className="text-sm font-medium">Auto-pause music when done</p>
                <p className="text-xs text-muted-foreground">Pauses playback when the timer hits 00:00.</p>
              </div>
              <Switch aria-label="Auto-pause music when done" checked={pomodoroAutoPause} onCheckedChange={setPomodoroAutoPause} />
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
