import { useMemo } from "react";
import { useTrackFinder } from "@/components/library/useLibrary";
import { albumKey, artistKey } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";
import { canPlayLocal } from "@/lib/runtime";
import { isServerPath } from "@/lib/server/serverSong";
import type { LibraryPage } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

interface SongPages {
  album: LibraryPage | null;
  artist: LibraryPage | null;
}

const NONE: SongPages = { album: null, artist: null };

function pagesOf(song: LocalTrack): SongPages {
  if (isServerPath(song.path)) {
    const { albumId, artistId } = song.onServer ?? {};
    return {
      album: albumId ? { kind: "server", page: { kind: "album", id: albumId } } : null,
      artist: artistId ? { kind: "server", page: { kind: "artist", id: artistId } } : null,
    };
  }
  const album = albumKey(song);
  const artist = artistKey(song);
  return { album: album ? { kind: "album", key: album } : null, artist: artist ? { kind: "artist", key: artist } : null };
}

/** The library pages of the song that's playing, also when another app plays a song that's in the library too. */
export function useSongPages(): SongPages {
  const finder = useTrackFinder();
  const path = usePlayerStore((s) => (s.localActive ? s.track?.queueUid : undefined));
  const title = usePlayerStore((s) => s.track?.title);
  const artist = usePlayerStore((s) => s.track?.artist);
  const durationMs = usePlayerStore((s) => s.track?.durationMs);
  return useMemo(() => {
    if (!title || !artist || !durationMs || !canPlayLocal()) return NONE;
    const song = path
      ? finder.find({ path, title, artist, album: usePlayerStore.getState().track?.album ?? "", durationMs })
      : finder.findSong(title, artist, durationMs);
    return song ? pagesOf(song) : NONE;
  }, [finder, path, title, artist, durationMs]);
}
