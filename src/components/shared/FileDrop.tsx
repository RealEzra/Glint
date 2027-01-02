import { useEffect, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { FileAudio } from "lucide-react";
import { canAdd, isJamOn, useJamStore } from "@/store/jamStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

const isPlaylistFile = (path: string) => /\.m3u8?$/i.test(path);

/** Plays audio files and folders dropped anywhere on the window, or adds them to the Jam. Desktop main window only. */
export function FileDrop() {
  const [dropping, setDropping] = useState(false);
  const what = useJamStore((s) => (!isJamOn(s) ? "Drop to play" : canAdd(s) ? "Drop to add to the Jam" : "Only the host adds songs to this Jam"));

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    const open = async (paths: string[]) => {
      const error = paths.every(isPlaylistFile)
        ? "To add a playlist file, use Import under Playlists in your library."
        : await usePlayerStore.getState().openLocalPaths(paths);
      if (error) useMessageStore.getState().showError(error);
    };
    getCurrentWebview()
      .onDragDropEvent(({ payload }) => {
        // Things dragged inside Glint, such as a song in Up next, have no paths
        if (payload.type === "enter") setDropping(payload.paths.length > 0);
        else if (payload.type !== "over") setDropping(false);
        if (payload.type === "drop" && payload.paths.length > 0) void open(payload.paths);
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  if (!dropping) return null;
  return (
    <div className="pointer-events-none fixed inset-2 z-[80] flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-background/60">
      <p role="status" className="solid-panel flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold shadow-xl">
        <FileAudio aria-hidden className="h-4 w-4 text-primary" /> {what}
      </p>
    </div>
  );
}
