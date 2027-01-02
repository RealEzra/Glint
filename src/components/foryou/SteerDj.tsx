import { Flame, Leaf, Loader2, Repeat2 } from "lucide-react";
import { EveningNow } from "@/components/foryou/EveningCurve";
import { Button } from "@/components/ui/button";
import type { Steer } from "@/lib/foryou/smartDj";
import { cn } from "@/lib/utils";
import { useDjStore } from "@/store/djStore";

const WAYS: { how: Steer; label: string; title: string; Icon: typeof Flame }[] = [
  { how: "calmer", label: "Calmer", title: "Calmer songs from the next one on", Icon: Leaf },
  { how: "same", label: "Like this", title: "More songs like the one that's playing", Icon: Repeat2 },
  { how: "livelier", label: "Livelier", title: "Livelier songs from the next one on", Icon: Flame },
];
const DONE: Record<Steer | "drawn", string> = { drawn: "Changed", calmer: "Calmer now", same: "More like this", livelier: "Livelier now" };

/** Changes the mood of a Smart DJ mix while it plays. Shows nothing when none is playing. */
export function SteerDj({ small = false, className }: { small?: boolean; className?: string }) {
  const { steerable, steering, steered, steer, evening } = useDjStore();
  if (!steerable) return null;
  const buttons = WAYS.filter(({ how }) => !small || how !== "same").map(({ how, label, title, Icon }) =>
    small ? (
      <Button key={how} variant="ghost" size="icon-sm" aria-label={title} title={title} disabled={steering} onClick={() => void steer(how)}><Icon className="h-4 w-4" /></Button>
    ) : (
      <Button key={how} variant="secondary" size="sm" title={title} disabled={steering} onClick={() => void steer(how)} className="h-8 min-w-0 flex-auto rounded-full px-2.5 text-xs pointer-coarse:h-10">
        <Icon /> <span className="truncate">{label}</span>
      </Button>
    )
  );
  if (small) return <div role="group" aria-label="Mood of the mix" className={cn("flex items-center", className)}>{buttons}</div>;
  if (evening) return <EveningNow className={className} />;
  return (
    <div className={cn("space-y-1.5", className)}>
      <div role="group" aria-label="Mood of the mix" className="flex gap-1.5">{buttons}</div>
      <p role="status" className="flex min-h-4 items-center gap-1.5 truncate text-xs text-muted-foreground">
        {steering ? <><Loader2 aria-hidden className="h-3 w-3 animate-spin" /> Looking for songs</> : steered ? `${DONE[steered.how]}, from “${steered.next}” on` : "Smart DJ is playing. Where should it go?"}
      </p>
    </div>
  );
}
