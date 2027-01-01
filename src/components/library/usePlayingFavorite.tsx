import { useCallback, useEffect, useMemo, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { useFavorites } from "@/components/library/useLibrary";
import { everyTrack } from "@/lib/local/hiddenCopies";
import { isMiniWindow } from "@/lib/runtime";
import { isOnServer } from "@/lib/server/serverSong";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { useServerStore } from "@/store/serverStore";

export interface PlayingFavorite {
  saved: boolean;
  toggle: () => void;
}

/** Whether the song playing now is a favorite, or null when it isn't from the library or the music server. */
export function usePlayingFavorite(): PlayingFavorite | null {
  const path = usePlayerStore((s) => (s.localActive ? s.track?.queueUid : undefined));
  const server = useServerStore((s) => s.server?.key);
  const tracks = useLibraryStore(everyTrack);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const favorites = useFavorites();
  const track = useMemo(() => {
    if (!path) return undefined;
    const playing = usePlayerStore.getState().track;
    if (!isOnServer(path, server) || !playing) return tracks.find((t) => t.path === path);
    const { title, artist, album, durationMs } = playing;
    return { path, title, artist, album, durationMs };
  }, [tracks, path, server]);
  const ref = track && favorites.get(track.path);
  return useMemo(
    () => {
      if (!track) return null;
      const toggle = () => {
        const undo = toggleFavorite(track, ref);
        if (undo) useMessageStore.getState().show(`Removed “${track.title}” from favorites`, { undo });
      };
      return { saved: Boolean(ref), toggle };
    },
    [track, ref, toggleFavorite]
  );
}

const STATE = "glint-widget-favorite";
const REQUEST = "glint-widget-favorite-request";
const TOGGLE = "glint-widget-favorite-toggle";

/** Only the main window has the library, so it tells the widget about favorites. */
export function ShareFavoriteWithWidget() {
  const favorite = usePlayingFavorite();
  useEffect(() => {
    const send = () => void emit(STATE, favorite ? favorite.saved : null).catch(() => {});
    send();
    const pending = [listen(REQUEST, send), listen(TOGGLE, () => favorite?.toggle())];
    return () => pending.forEach((p) => void p.then((stop) => stop()).catch(() => {}));
  }, [favorite]);
  return null;
}

/** The same answer in the widget, asked from the main window when the widget has its own. */
export function useWidgetFavorite(): PlayingFavorite | null {
  const here = usePlayingFavorite();
  const [saved, setSaved] = useState<boolean | null>(null);
  const remote = isMiniWindow();
  useEffect(() => {
    if (!remote) return;
    const pending = listen<boolean | null>(STATE, (e) => setSaved(e.payload));
    void pending.then(() => emit(REQUEST)).catch(() => {});
    return () => void pending.then((stop) => stop()).catch(() => {});
  }, [remote]);
  const toggle = useCallback(() => void emit(TOGGLE).catch(() => {}), []);
  if (!remote) return here;
  return saved === null ? null : { saved, toggle };
}
