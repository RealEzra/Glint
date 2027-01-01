import { useState } from "react";
import { Loader2, Play } from "lucide-react";
import { SliderRow } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { fitMoment, MAX_MOMENT_MS, MIN_MOMENT_MS, MOMENT_MS, type Moment, momentAround } from "@/lib/foryou/moments";
import type { LocalTrack } from "@/lib/local/types";
import { formatDuration } from "@/lib/utils";
import { useMessageStore } from "@/store/messageStore";
import { useMomentsStore } from "@/store/momentsStore";
import { useReelStore } from "@/store/reelStore";

interface MomentFormProps {
  track: LocalTrack;
  /** The part around here is offered first. */
  positionMs?: number;
  /** An existing moment to change. */
  moment?: Moment;
  onDone: () => void;
  onCancel: () => void;
}

/** Picks the part of a song to keep. */
export function MomentForm({ track, positionMs, moment, onDone, onCancel }: MomentFormProps) {
  const [part, setPart] = useState(() =>
    moment ? { startMs: moment.startMs, lengthMs: moment.lengthMs } : positionMs === undefined ? fitMoment(0, MOMENT_MS, track.durationMs) : momentAround(positionMs, track.durationMs)
  );
  const [note, setNote] = useState(moment?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const playReel = useReelStore((s) => s.play);
  const trying = useReelStore((s) => s.playing[0]?.id === "try");
  const { startMs, lengthMs } = part;
  const longest = track.durationMs > 0 ? Math.min(MAX_MOMENT_MS, track.durationMs) : MAX_MOMENT_MS;
  const lastStart = Math.max(1000, track.durationMs - lengthMs);

  const save = () => {
    const { add, change } = useMomentsStore.getState();
    try {
      if (moment) change(moment.id, { ...part, note: note.trim() });
      else add(track, { ...part, note: note.trim() });
    } catch (err) {
      return setError((err as Error).message);
    }
    if (!moment) useMessageStore.getState().show(`Saved a moment of “${track.title}”. It's on the For you page.`);
    onDone();
  };
  const listen = () => void playReel([{ track, moment: { ...track, ...part, id: "try", note: "", createdAt: 0 } }], true);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {/* Where the part is in the song */}
      <div aria-hidden className="space-y-1">
        <div className="relative h-2 overflow-hidden rounded-full bg-muted">
          {track.durationMs > 0 && (
            <div className="absolute inset-y-0 min-w-1.5 rounded-full bg-primary" style={{ left: `${(startMs / track.durationMs) * 100}%`, width: `${(lengthMs / track.durationMs) * 100}%` }} />
          )}
        </div>
        <p className="text-center text-sm font-medium tabular-nums">{formatDuration(startMs)} – {formatDuration(startMs + lengthMs)}</p>
      </div>
      {track.durationMs > 0 && (
        <SliderRow label="Start" value={Math.min(startMs, lastStart)} shown={formatDuration(startMs)} min={0} max={lastStart} step={500} onChange={(v) => setPart(fitMoment(v, lengthMs, track.durationMs))} />
      )}
      <SliderRow label="Length" value={lengthMs} shown={`${Math.round(lengthMs / 1000)} seconds`} min={Math.min(MIN_MOMENT_MS, longest)} max={longest} step={1000} onChange={(v) => setPart(fitMoment(startMs, v, track.durationMs))} />
      <Input value={note} maxLength={120} aria-label="Note" placeholder="Why you love this part (optional)" onChange={(e) => setNote(e.target.value)} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" onClick={listen}>
          {trying ? <Loader2 className="animate-spin" /> : <Play className="fill-current" />} Listen to it
        </Button>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
          <Button type="submit" size="sm">{moment ? "Save" : "Save moment"}</Button>
        </div>
      </div>
    </form>
  );
}

/** Mount it only while it's open. */
export function MomentDialog({ onClose, ...form }: Omit<MomentFormProps, "onDone" | "onCancel"> & { onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{form.moment ? "Change this moment" : "Save this moment"}</DialogTitle>
          <DialogDescription className="truncate">{form.track.title} · {form.track.artist}</DialogDescription>
        </DialogHeader>
        <MomentForm {...form} onDone={onClose} onCancel={onClose} />
      </DialogContent>
    </Dialog>
  );
}
