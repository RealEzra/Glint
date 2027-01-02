import { useMemo } from "react";
import { useTrackFinder } from "@/components/library/useLibrary";
import type { TrackRef } from "@/lib/local/playlists";
import { libraryCopy } from "@/store/djStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

/** What was saved for the song that plays, also after its file moved. */
export function useOfThisSong<T extends TrackRef>(saved: T[]): T[] {
  const track = usePlayerStore((s) => s.track);
  const finder = useTrackFinder();
  return useMemo(() => {
    const path = saved.length > 0 && libraryCopy(track, finder)?.path;
    return path ? saved.filter((s) => s.path === path || finder.find(s)?.path === path) : [];
  }, [saved, track, finder]);
}

/** Hands a problem to the person instead of the console. */
export function tryTo(then: () => void) {
  try {
    then();
  } catch (e) {
    useMessageStore.getState().showError((e as Error).message);
  }
}
