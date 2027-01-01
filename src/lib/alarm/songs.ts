import type { AlarmMusic } from "@/lib/alarm/alarm";
import { getCachedBpm } from "@/lib/credits/bpmCache";
import { everyTrack } from "@/lib/local/hiddenCopies";
import { TrackFinder } from "@/lib/local/playlists";
import { countPlays, countsSince, smartSongs } from "@/lib/local/smartPlaylists";
import type { LocalTrack } from "@/lib/local/types";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { libraryLoaded } from "@/store/playerStore";
import { useServerStore } from "@/store/serverStore";

/** The songs of a playlist that can be played right now. Everything is looked up at that moment, since the page may be anywhere. */
export async function alarmSongs(music: AlarmMusic): Promise<LocalTrack[]> {
  await Promise.all([libraryLoaded(), useServerStore.getState().init()]);
  const library = useLibraryStore.getState();
  const { tracks, favorites, playlists } = library;
  const finder = new TrackFinder(everyTrack(library), useServerStore.getState().server?.key ?? null);
  const there = (found: (LocalTrack | null)[]) => found.filter((t): t is LocalTrack => t !== null && !t.missing);
  const favorite = there(finder.resolve(favorites).map((r) => r.track));
  if (music === "favorites") return favorite;
  const playlist = playlists.find((p) => p.id === music);
  if (!playlist) return [];
  if (!playlist.rules) return there(finder.resolve(playlist.tracks).map((r) => r.track));
  const now = Date.now();
  const paths = new Set(favorite.map((t) => t.path));
  const counts = countPlays(useExtrasStore.getState().listeningHistory, finder, countsSince(playlist.rules, now));
  return there(smartSongs(playlist.rules, { tracks, counts, isFavorite: (path) => paths.has(path), now, bpmLookup: (t) => getCachedBpm(t.title, t.artist)?.bpm }));
}
