import { useEffect, useState } from "react";
import { formatDuration } from "@/lib/utils";
import { useExtrasStore } from "@/store/extrasStore";

/** How the sleep timer is written on its buttons, and in full for screen readers. Null while it's off. */
export function sleepLabel(endsAt: number | null, endOfTrack: boolean, now: number): { short: string; full: string } | null {
  if (endOfTrack) return { short: "End", full: "Sleep timer: pausing when this song ends" };
  if (!endsAt) return null;
  const left = Math.max(0, endsAt - now);
  const short = left >= 60_000 ? `${Math.ceil(left / 60_000)}m` : `${Math.max(1, Math.ceil(left / 1000))}s`;
  return { short, full: `Sleep timer: pausing in ${formatDuration(left)}` };
}

export function useSleepLabel() {
  const endsAt = useExtrasStore((s) => s.sleepEndsAt);
  const endOfTrack = useExtrasStore((s) => s.sleepEndOfTrack);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(id);
  }, [endsAt]);
  return sleepLabel(endsAt, endOfTrack, now);
}
