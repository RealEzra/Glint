import { Play, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { usePlayerStore } from "@/store/playerStore";

/** Offers to carry on with the queue from last time. It never starts by itself, since another app may be playing. */
export function ContinueQueue({ className }: { className?: string }) {
  const saved = usePlayerStore((s) => s.savedQueue);
  const { resumeSavedQueue, forgetSavedQueue } = usePlayerStore.getState();
  if (!saved) return null;
  const { track, upcoming } = saved;
  return (
    <div className={cn("flex items-center gap-3 rounded-2xl border border-primary/40 bg-primary/10 px-4 py-2.5 text-left text-sm", className)}>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">Continue with “{track.title}”</p>
        <p className="truncate text-xs text-muted-foreground">
          {track.artist}
          {upcoming > 0 && ` · ${upcoming.toLocaleString()} more up next`}
        </p>
      </div>
      <Button size="sm" className="shrink-0 rounded-full" onClick={() => void resumeSavedQueue()}><Play className="fill-current" /> Continue</Button>
      <Button size="icon-sm" variant="ghost" className="shrink-0 rounded-full" aria-label="Forget this queue" title="Forget this queue" onClick={forgetSavedQueue}><X /></Button>
    </div>
  );
}
