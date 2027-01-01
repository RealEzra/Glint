import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isAndroidRuntime, isTauriRuntime } from "@/lib/runtime";
import { usePlayerStore } from "@/store/playerStore";

const APP_TITLE = "Glint — Media Player";

/** Puts the song in the window title, and tells screen readers when it changes. */
export function NowPlayingStatus() {
  const song = usePlayerStore((s) => (s.track ? `${s.track.title} by ${s.track.artist}` : ""));
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  useEffect(() => {
    const title = song && isPlaying ? `${song} · Glint` : APP_TITLE;
    document.title = title;
    if (isTauriRuntime() && !isAndroidRuntime()) void getCurrentWindow().setTitle(title).catch(() => {});
  }, [song, isPlaying]);

  return <p role="status" className="sr-only">{song && `Now playing: ${song}`}</p>;
}
