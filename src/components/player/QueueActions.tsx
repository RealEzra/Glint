import { useState } from "react";
import { ListPlus, ListX, Undo2 } from "lucide-react";
import { NameDialog } from "@/components/library/NameDialog";
import { Button } from "@/components/ui/button";
import type { LocalTrack } from "@/lib/local/types";
import { useLibraryStore } from "@/store/libraryStore";
import { QUEUE_MESSAGE, useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

/** Undo, save and clear for songs from the library. Spotify's queue can't do any of these. */
export function QueueActions() {
  const localActive = usePlayerStore((s) => s.localActive);
  const empty = usePlayerStore((s) => s.queue.length === 0);
  const canUndo = usePlayerStore((s) => s.canUndoQueue);
  const { undoQueueEdit, clearQueue, localUpNext } = usePlayerStore.getState();
  const show = useMessageStore((s) => s.show);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  // The songs are picked when the window opens, so the next one starting doesn't change them
  const [saving, setSaving] = useState<LocalTrack[] | null>(null);
  if (!localActive) return null;

  const today = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return (
    <>
      {canUndo && (
        <Button variant="ghost" size="sm" className="h-7 rounded-full px-2.5 text-xs" onClick={undoQueueEdit}>
          <Undo2 className="h-3.5 w-3.5" /> Undo
        </Button>
      )}
      <Button variant="ghost" size="icon-sm" className="h-7 w-7 rounded-full" aria-label="Save as a playlist" title="Save as a playlist" onClick={() => setSaving(localUpNext())}>
        <ListPlus className="h-3.5 w-3.5" />
      </Button>
      <Button variant="ghost" size="icon-sm" className="h-7 w-7 rounded-full" aria-label="Clear up next" title="Clear up next" disabled={empty} onClick={() => {
        clearQueue();
        show("Cleared up next", { about: QUEUE_MESSAGE, undo: undoQueueEdit });
      }}>
        <ListX className="h-3.5 w-3.5" />
      </Button>
      {saving && (
        <NameDialog
          title="Save as a playlist"
          initial={`Queue, ${today}`}
          action="Save"
          onClose={() => setSaving(null)}
          onSubmit={(name) => {
            if (createPlaylist(name, saving)) show(`Saved as “${name}”`);
          }}
        />
      )}
    </>
  );
}
