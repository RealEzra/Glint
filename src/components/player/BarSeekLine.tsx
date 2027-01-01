import { useState } from "react";
import { SeekPreview } from "@/components/player/SeekBar";
import { Slider } from "@/components/ui/slider";
import { formatDuration } from "@/lib/utils";
import { usePlayerStore } from "@/store/playerStore";

/** The thin line on top of the narrow player bar. It looks small, but the area around it can be dragged too. */
export function BarSeekLine() {
  const progressMs = usePlayerStore((s) => s.progressMs);
  const durationMs = usePlayerStore((s) => s.track?.durationMs) || 0;
  const setProgressPreview = usePlayerStore((s) => s.setProgressPreview);
  const seek = usePlayerStore((s) => s.seek);
  const [dragging, setDragging] = useState(false);
  const stop = () => setDragging(false);

  return (
    <div className="bar-seek-line relative h-[3px] md:hidden" data-dragging={dragging}>
      {dragging && durationMs > 0 && (
        <SeekPreview ms={progressMs} durationMs={durationMs} className="mx-2 mb-3" />
      )}
      <Slider
        aria-label="Seek"
        aria-valuetext={formatDuration(progressMs)}
        value={[durationMs ? Math.min(progressMs, durationMs) : 0]}
        max={durationMs || 100}
        disabled={!durationMs}
        step={1000}
        onPointerDown={() => setDragging(durationMs > 0)}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
        onValueChange={([val]) => setProgressPreview(val)}
        onValueCommit={([val]) => void seek(val)}
        className="absolute inset-x-0 -top-2 h-7 w-full py-0"
      />
    </div>
  );
}
