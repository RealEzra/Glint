import { useEffect, useState } from "react";
import { AlarmClock, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDuration } from "@/lib/utils";
import { canWake } from "@/store/alarmStore";
import { useExtrasStore } from "@/store/extrasStore";
import { useWindowStore } from "@/store/windowStore";

export function SleepTimerDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Sleep timer</DialogTitle>
          <DialogDescription>Pauses the music by itself.</DialogDescription>
        </DialogHeader>
        <SleepTimer open={open} />
        {canWake() && (
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            onClick={() => {
              onOpenChange(false);
              useWindowStore.getState().ask("alarm");
            }}
          >
            <AlarmClock /> Wake up with music
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SleepTimer({ open }: { open: boolean }) {
  const sleepEndsAt = useExtrasStore((s) => s.sleepEndsAt);
  const sleepEndOfTrack = useExtrasStore((s) => s.sleepEndOfTrack);
  const setSleepMinutes = useExtrasStore((s) => s.setSleepMinutes);
  const setSleepEndOfTrack = useExtrasStore((s) => s.setSleepEndOfTrack);
  const cancelSleepTimer = useExtrasStore((s) => s.cancelSleepTimer);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!open || !sleepEndsAt) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open, sleepEndsAt]);

  const sleepRemainingMs = sleepEndsAt ? Math.max(0, sleepEndsAt - now) : 0;

  return (
    <div className="space-y-4">
      {(sleepEndsAt || sleepEndOfTrack) && (
        <div className="flex items-center justify-between rounded-xl border border-primary/40 bg-primary/10 px-3.5 py-2.5 text-sm">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" />
            <span className="font-medium">
              {sleepEndOfTrack ? "Pausing when this song ends" : `Pausing in ${formatDuration(sleepRemainingMs)}`}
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
        When this song ends
      </Button>
    </div>
  );
}
