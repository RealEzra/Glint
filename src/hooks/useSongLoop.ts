import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

/** The loop of the song that plays, or null while it has none or only a start. */
export function useSongLoop(): { from: number; to: number } | null {
  const id = usePlayerStore((s) => s.track?.id);
  const ours = useExtrasStore((s) => s.loopTrackId === id);
  const from = useExtrasStore((s) => s.loopA);
  const to = useExtrasStore((s) => s.loopB);
  return ours && from !== null && to !== null ? { from, to } : null;
}
