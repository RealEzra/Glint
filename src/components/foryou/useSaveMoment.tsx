import { type ReactNode, useMemo, useState } from "react";
import { MomentDialog } from "@/components/foryou/MomentDialog";
import { useTrackFinder } from "@/components/library/useLibrary";
import type { LocalTrack } from "@/lib/local/types";
import { libraryCopy } from "@/store/djStore";
import { usePlayerStore } from "@/store/playerStore";

/** For a button that saves the part of the song playing now. `save` is null when the song isn't in the library. */
export function useSaveMoment(): { save: (() => void) | null; dialog: ReactNode } {
  const playing = usePlayerStore((s) => s.track);
  const finder = useTrackFinder();
  const track = useMemo(() => libraryCopy(playing, finder), [playing, finder]);
  const [open, setOpen] = useState<{ track: LocalTrack; positionMs: number } | null>(null);
  return {
    save: track && (() => setOpen({ track, positionMs: usePlayerStore.getState().progressMs })),
    dialog: open && <MomentDialog {...open} onClose={() => setOpen(null)} />,
  };
}
