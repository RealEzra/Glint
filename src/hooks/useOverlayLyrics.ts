import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useLyrics } from "@/hooks/useLyrics";
import { useRomanized } from "@/hooks/useRomanized";
import { isMainWindow } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/**
 * Gives the stream overlay the playing song's lyrics while one that shows them is open, even when no lyrics are open
 * in Glint. The server picks the current line, because timers here slow down while the window is hidden.
 */
export function useOverlayLyrics() {
  const main = isMainWindow();
  const track = usePlayerStore((s) => s.track);
  const [wanted, setWanted] = useState(false);

  // Sent again and again until the lyrics arrive
  useEffect(() => {
    if (!main) return;
    const listening = listen("glint-overlay-lyrics", () => setWanted(true));
    return () => void listening.then((stop) => stop()).catch(() => {});
  }, [main]);

  // Without an overlay, songs aren't looked up for it
  useEffect(() => {
    if (main) invoke<boolean>("overlay_wants_lyrics").then(setWanted).catch(() => {});
  }, [main, track?.id]);

  const enabled = main && wanted && Boolean(track);
  const { data, isLoading } = useLyrics(track, enabled);
  const { lyrics } = useRomanized(data);
  const lyricsOffsetMs = useAppStore((s) => s.lyricsOffsetMs);
  const title = track?.title;
  const artist = track?.artist;
  const synced = lyrics?.syncedLines;

  useEffect(() => {
    if (!enabled || isLoading) return;
    const lines = (synced ?? []).map((l) => ({ timeMs: l.timeMs - lyricsOffsetMs, text: l.text }));
    invoke("sync_overlay_lyrics", { lyrics: { title, artist, lines } }).catch(() => {});
  }, [enabled, isLoading, title, artist, synced, lyricsOffsetMs]);
}
