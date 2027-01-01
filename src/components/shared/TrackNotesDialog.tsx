import { useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, Flag, Play, Plus, StickyNote, Trash2 } from "lucide-react";
import { MomentForm } from "@/components/foryou/MomentDialog";
import { useTrackFinder } from "@/components/library/useLibrary";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { formatDuration } from "@/lib/utils";
import { libraryCopy } from "@/store/djStore";
import { useExtrasStore } from "@/store/extrasStore";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";

interface TrackNotesDialogProps {
  track: CompanionTrack | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Stays on the song it was opened for, even when the next one starts. */
export function TrackNotesDialog({ track, open, onOpenChange }: TrackNotesDialogProps) {
  const [openedFor, setOpenedFor] = useState<CompanionTrack | null>(null);
  if (open && !openedFor && track) setOpenedFor(track);
  if (!open && openedFor) setOpenedFor(null);

  return (
    <Dialog open={open && openedFor !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        {openedFor && (
          <TrackNotes track={openedFor} isPlaying={openedFor.id === track?.id} onClose={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** `isPlaying` is whether this is still the player's song, so its position can be used. */
function TrackNotes({ track, isPlaying, onClose }: { track: CompanionTrack; isPlaying: boolean; onClose: () => void }) {
  const progressMs = usePlayerStore((s) => s.progressMs);
  const seek = usePlayerStore((s) => s.seek);
  const trackNotes = useExtrasStore((s) => s.trackNotes);
  const saveTrackNote = useExtrasStore((s) => s.saveTrackNote);
  const addBookmark = useExtrasStore((s) => s.addBookmark);
  const removeBookmark = useExtrasStore((s) => s.removeBookmark);

  const entry = trackNotes[track.id];
  const [noteText, setNoteText] = useState(entry?.note ?? "");
  const [bookmarkLabel, setBookmarkLabel] = useState("");

  const save = () => {
    const saved = useExtrasStore.getState().trackNotes[track.id]?.note ?? "";
    if (noteText !== saved) saveTrackNote(track.id, noteText);
  };
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  // Escape, or turning the phone, closes this without the text field losing focus first
  useEffect(() => () => saveRef.current(), []);

  const bookmarks = entry?.bookmarks ?? [];

  // Only songs from the library can be played again from here, so only those have moments
  const finder = useTrackFinder();
  const song = useMemo(() => (isPlaying ? libraryCopy(track, finder) : null), [isPlaying, track, finder]);
  /** Where the song was when "Save this moment" was pressed. */
  const [momentAt, setMomentAt] = useState<number | null>(null);

  const handleAddBookmark = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPlaying) return;
    addBookmark(track.id, progressMs, bookmarkLabel || `Moment at ${formatDuration(progressMs)}`);
    setBookmarkLabel("");
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 truncate">
          <StickyNote className="h-4 w-4 text-primary shrink-0" />
          <span className="truncate">Notes and bookmarks</span>
        </DialogTitle>
        <DialogDescription className="truncate">{track.title} · {track.artist}</DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Timestamp Bookmarks
          </p>
          <form onSubmit={handleAddBookmark} className="flex items-center gap-2">
            <Input
              value={bookmarkLabel}
              onChange={(e) => setBookmarkLabel(e.target.value)}
              disabled={!isPlaying}
              placeholder={isPlaying ? `Note for ${formatDuration(progressMs)}...` : "Play this song to add bookmarks"}
              className="flex-1 text-xs"
            />
            <Button type="submit" size="sm" disabled={!isPlaying}>
              <Plus className="h-3.5 w-3.5" />
              {isPlaying ? formatDuration(progressMs) : "Add"}
            </Button>
          </form>

          {bookmarks.length > 0 ? (
            <ScrollArea className="max-h-36">
              <div className="space-y-1 pr-2">
                {bookmarks.map((bm) => (
                  <div key={bm.id} className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-2.5 py-1.5 text-xs">
                    <button
                      type="button"
                      disabled={!isPlaying}
                      onClick={() => seek(bm.timeMs)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left enabled:hover:text-primary enabled:cursor-pointer"
                    >
                      <Play className="h-3 w-3 shrink-0 fill-current text-primary" />
                      <span className="font-mono text-xs text-primary">{formatDuration(bm.timeMs)}</span>
                      <span className="truncate">{bm.label}</span>
                    </button>
                    <button title="Remove bookmark"
                      type="button"
                      onClick={() => removeBookmark(track.id, bm.id)}
                      className="text-muted-foreground hover:text-destructive cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </ScrollArea>
          ) : (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground py-1">
              <Bookmark className="h-3.5 w-3.5 opacity-60" />
              No bookmarks yet.
            </p>
          )}
        </div>

        {song && (
          <>
            <Separator />
            <div className="space-y-3">
              {momentAt === null ? (
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">Love this part? Keep it and play it again from the For you page.</p>
                  <Button variant="outline" size="sm" className="shrink-0" onClick={() => setMomentAt(progressMs)}>
                    <Flag /> Save this moment
                  </Button>
                </div>
              ) : (
                <MomentForm track={song} positionMs={momentAt} onDone={() => setMomentAt(null)} onCancel={() => setMomentAt(null)} />
              )}
            </div>
          </>
        )}

        <Separator />

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Personal notes</p>
          <textarea
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            onBlur={save}
            rows={4}
            placeholder="Write down thoughts, chords, or memories..."
            className="w-full resize-none rounded-lg border border-input bg-transparent p-2.5 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <div className="flex justify-end">
            <Button size="sm" onClick={onClose}>
              Save Note
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
