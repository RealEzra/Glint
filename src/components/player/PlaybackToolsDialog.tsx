import { GraduationCap, Pause, Play, Repeat, RotateCcw, Timer } from "lucide-react";
import { LoopEditor, PracticeSound } from "@/components/effects/Practice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

interface PlaybackToolsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PlaybackToolsDialog({ open, onOpenChange }: PlaybackToolsDialogProps) {
  // Glint can only change how its own songs sound
  const localActive = usePlayerStore((s) => s.localActive);

  const pomodoroMode = useExtrasStore((s) => s.pomodoroMode);
  const pomodoroRemainingSec = useExtrasStore((s) => s.pomodoroRemainingSec);
  const pomodoroRunning = useExtrasStore((s) => s.pomodoroRunning);
  const pomodoroAutoPause = useExtrasStore((s) => s.pomodoroAutoPause);
  const setPomodoroPreset = useExtrasStore((s) => s.setPomodoroPreset);
  const togglePomodoro = useExtrasStore((s) => s.togglePomodoro);
  const resetPomodoro = useExtrasStore((s) => s.resetPomodoro);
  const setPomodoroAutoPause = useExtrasStore((s) => s.setPomodoroAutoPause);

  const pomoMin = Math.floor(pomodoroRemainingSec / 60);
  const pomoSec = pomodoroRemainingSec % 60;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{localActive ? "Practice and focus timer" : "Loop and focus timer"}</DialogTitle>
          <DialogDescription>{localActive ? "Learn a song part by part, slower or in another key, or time your focus." : "Repeat part of a song, or time your focus."}</DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="loop" className="mt-2">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="loop">
              {localActive ? <><GraduationCap className="mr-1.5 h-3.5 w-3.5" />Practice</> : <><Repeat className="mr-1.5 h-3.5 w-3.5" />Loop</>}
            </TabsTrigger>
            <TabsTrigger value="focus"><Timer className="mr-1.5 h-3.5 w-3.5" />Focus</TabsTrigger>
          </TabsList>

          <TabsContent value="loop" className="space-y-4 pt-2">
            <LoopEditor />
            {localActive && <PracticeSound />}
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
