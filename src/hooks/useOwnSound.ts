import { canPlayLocal } from "@/lib/runtime";
import { makesOwnSound } from "@/lib/settingsIndex";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";
import { useServerStore } from "@/store/serverStore";

/** For settings of the sound, which do nothing while another app plays. */
export function useOwnSound(): boolean {
  const localActive = usePlayerStore((s) => s.localActive);
  const hasTrack = usePlayerStore((s) => s.track !== null);
  const hasSongs = useLibraryStore((s) => s.tracks.length > 0);
  const hasServer = useServerStore((s) => s.server !== null);
  return makesOwnSound(localActive, hasTrack, canPlayLocal() && (hasSongs || hasServer));
}
