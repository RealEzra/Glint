import { useEffect, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { FileAudio, FolderOpen, Library, Loader2, Square } from "lucide-react";
import { ContinueQueue } from "@/components/library/ContinueQueue";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** Opens audio files and folders on this computer. Desktop main window only. */
export function LocalMusicSection({ className }: { className?: string }) {
  const localActive = usePlayerStore((s) => s.localActive);
  const pickLocalMedia = usePlayerStore((s) => s.pickLocalMedia);
  const openLocalPaths = usePlayerStore((s) => s.openLocalPaths);
  const stopLocal = usePlayerStore((s) => s.stopLocal);

  const navigate = useAppStore((s) => s.navigate);

  const [busy, setBusy] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const run = async (open: () => Promise<string | null>) => {
    setBusy(true);
    setMessage(null);
    setMessage(await open());
    setBusy(false);
  };

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    getCurrentWebview()
      .onDragDropEvent(({ payload }) => {
        setDropping(payload.type === "enter" || payload.type === "over");
        if (payload.type === "drop" && payload.paths.length > 0) {
          void run(() => openLocalPaths(payload.paths));
        }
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
  }, [openLocalPaths]);

  return (
    <section className={cn("rounded-3xl p-4 sm:p-5", dropping && "ring-2 ring-primary", className)}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold tracking-tight">
            <FileAudio className="h-4 w-4 text-primary" />
            Music on this computer
          </h2>
          <p className="text-xs text-muted-foreground">
            {localActive
              ? "Playing local files. Anything you add goes to the end of Up next."
              : "Play files or folders once without saving them, or drop them here. Add folders to your library to keep them."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" className="rounded-full" onClick={() => navigate({ type: "library" })}>
            <Library className="h-3.5 w-3.5" />
            Library
          </Button>
          {busy && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          <Button size="sm" variant="secondary" className="rounded-full" disabled={busy} onClick={() => void run(() => pickLocalMedia(false))}>
            <FileAudio className="h-3.5 w-3.5" />
            {localActive ? "Add files" : "Open files"}
          </Button>
          <Button size="sm" variant="secondary" className="rounded-full" disabled={busy} onClick={() => void run(() => pickLocalMedia(true))}>
            <FolderOpen className="h-3.5 w-3.5" />
            {localActive ? "Add folder" : "Open folder"}
          </Button>
          {localActive && (
            <Button size="sm" variant="ghost" className="rounded-full" onClick={stopLocal}>
              <Square className="h-3 w-3" />
              Stop
            </Button>
          )}
        </div>
      </div>
      <ContinueQueue className="mt-3" />
      {message && <p className="pt-2 text-xs text-destructive">{message}</p>}
    </section>
  );
}
