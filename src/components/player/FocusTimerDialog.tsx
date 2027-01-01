import { Pause, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useExtrasStore } from "@/store/extrasStore";

interface FocusTimerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const PRESETS = [
  { minutes: 25, mode: "focus", label: "25 min focus" },
  { minutes: 50, mode: "focus", label: "50 min focus" },
  { minutes: 5, mode: "break", label: "5 min break" },
] as const;

export function FocusTimerDialog({ open, onOpenChange }: FocusTimerDialogProps) {
  const mode = useExtrasStore((s) => s.pomodoroMode);
  const remaining = useExtrasStore((s) => s.pomodoroRemainingSec);
  const running = useExtrasStore((s) => s.pomodoroRunning);
  const autoPause = useExtrasStore((s) => s.pomodoroAutoPause);
  const { setPomodoroPreset, togglePomodoro, resetPomodoro, setPomodoroAutoPause } = useExtrasStore.getState();
  const two = (n: number) => String(n).padStart(2, "0");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Focus timer</DialogTitle>
          <DialogDescription>Work for a while, then take a break. A pet on the player bar naps while you focus.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <div className="flex flex-col items-center justify-center space-y-3 rounded-2xl border bg-muted/30 py-6">
            <span className="text-sm font-medium text-primary">{mode === "focus" ? "Time to focus" : "Time for a break"}</span>
            <div role="timer" className="text-4xl font-bold tabular-nums tracking-tight">{two(Math.floor(remaining / 60))}:{two(remaining % 60)}</div>
            <div className="flex items-center gap-2">
              <Button size="sm" className="rounded-full px-5" onClick={togglePomodoro}>
                {running ? <><Pause className="h-3.5 w-3.5 fill-current" /> Pause</> : <><Play className="h-3.5 w-3.5 fill-current" /> Start</>}
              </Button>
              <Button title="Reset timer" variant="outline" size="icon-sm" className="rounded-full" onClick={resetPomodoro}>
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {PRESETS.map(({ minutes, mode: kind, label }) => (
              <Button key={label} variant="outline" size="sm" onClick={() => setPomodoroPreset(minutes, kind)}>{label}</Button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-4 pt-1">
            <div>
              <p className="text-sm font-medium">Pause the music when the time is up</p>
              <p className="text-xs text-muted-foreground">So you notice without looking.</p>
            </div>
            <Switch aria-label="Pause the music when the time is up" checked={autoPause} onCheckedChange={setPomodoroAutoPause} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
