import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { LyricsResult } from "@/lib/lyrics/lrclib";
import { type SharedLyrics, shareLyrics, toShared } from "@/lib/lyrics/shareLyrics";
import { searchWords } from "@/lib/lyrics/songLyrics";
import { isDemoMode } from "@/lib/runtime";
import { formatDuration } from "@/lib/utils";
import type { CompanionTrack } from "@/store/playerStore";

/** Shows everything that would be sent to LRCLIB, and sends it only after a click. */
export function ShareLyricsDialog({ song, lyrics, onShared, onClose }: { song: CompanionTrack; lyrics: LyricsResult; onShared: () => void; onClose: () => void }) {
  const [names, setNames] = useState(() => ({ ...searchWords(song), album: song.album ?? "" }));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null);
  const cancel = useRef<HTMLButtonElement | null>(null);
  useEffect(() => () => stop.current?.abort(), []);

  const shared: SharedLyrics = toShared(names, song.durationMs, lyrics);
  const ready = Boolean(shared.trackName && shared.artistName && shared.albumName && shared.duration > 0);

  const send = async () => {
    const { signal } = (stop.current = new AbortController());
    setSending(true);
    setError(null);
    try {
      await shareLyrics(shared, signal);
      onShared();
      onClose();
    } catch (err) {
      if (signal.aborted) return;
      setError(err instanceof Error ? err.message : String(err));
      setSending(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-w-md"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          cancel.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="leading-tight">Share these lyrics with everyone?</DialogTitle>
          <DialogDescription>
            They go to LRCLIB, the open collection where Glint finds lyrics. Anyone can use them there, and Glint can't take them back.
          </DialogDescription>
        </DialogHeader>
        {/* No form, so Enter in a field can't send it */}
        <div className="space-y-4">
          <div className="space-y-2">
            {([["title", "Title"], ["artist", "Artist"], ["album", "Album"]] as const).map(([key, label]) => (
              <label key={key} className="flex items-center gap-3 text-sm">
                <span className="w-14 shrink-0 text-muted-foreground">{label}</span>
                <Input disabled={sending} value={names[key]} onChange={(e) => setNames({ ...names, [key]: e.target.value })} />
              </label>
            ))}
          </div>
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">{formatDuration(song.durationMs)} long · {lyrics.syncedLines.length} timed lines</p>
            <pre tabIndex={0} aria-label="The lyrics that are sent" className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl border border-border/70 p-3 font-mono text-xs leading-relaxed text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{shared.syncedLyrics}</pre>
          </div>
          <p className="text-xs text-muted-foreground">
            Only what you see here is sent. Nothing about you or your music is. Check that the names are right, and that the lyrics fit this exact version of the song.
            {isDemoMode() && " In this demo, nothing is sent."}
          </p>
          <p role={error ? "alert" : "status"} className={error ? "text-sm text-destructive" : "text-xs text-muted-foreground empty:hidden"}>
            {error ?? (sending ? "LRCLIB wants Glint to solve a small puzzle first, to keep spam out. That takes a few seconds." : !song.durationMs ? "The length of this song isn't known, so it can't be shared." : "")}
          </p>
          <div className="flex justify-end gap-2">
            <Button ref={cancel} variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm" disabled={!ready || sending} onClick={() => void send()}>{sending && <Loader2 className="animate-spin" />} {sending ? "Sharing…" : "Share with everyone"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
