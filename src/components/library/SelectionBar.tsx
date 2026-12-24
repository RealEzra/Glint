import { useState } from "react";
import { ListChecks, Play, Trash2, X } from "lucide-react";
import { SongMenu } from "@/components/library/SongMenu";
import type { SongSelection } from "@/components/library/useSongSelection";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { LocalTrack } from "@/lib/local/types";
import { usePlayerStore } from "@/store/playerStore";

interface SelectionBarProps {
  selection: SongSelection;
  total: number;
  onNewPlaylist: (tracks: LocalTrack[]) => void;
  onRemove?: (indexes: number[]) => void;
}

/** What to do with the picked songs. Stays at the bottom of the page while the list scrolls. */
export function SelectionBar({ selection, total, onNewPlaylist, onRemove }: SelectionBarProps) {
  const playLocalTracks = usePlayerStore((s) => s.playLocalTracks);
  const [confirming, setConfirming] = useState(false);
  const { indexes, tracks, clear } = selection;
  const playable = tracks.filter((t) => !t.missing);
  const songs = `${indexes.length.toLocaleString()} ${indexes.length === 1 ? "song" : "songs"}`;
  const remove = () => {
    onRemove?.(indexes);
    clear();
  };

  return (
    <div role="toolbar" aria-label="Selected songs" className="sticky bottom-3 z-20 mx-auto flex w-fit max-w-full items-center gap-1 rounded-full border bg-popover py-1.5 pl-1.5 pr-2 text-popover-foreground shadow-xl">
      <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label="Stop selecting" title="Stop selecting" onClick={clear}><X /></Button>
      <span className="whitespace-nowrap px-1 text-sm font-medium tabular-nums" aria-live="polite">{songs}</span>
      <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label="Select all" title="Select all" disabled={indexes.length === total} onClick={selection.selectAll}><ListChecks /></Button>
      {onRemove && (
        <Button
          variant="ghost"
          size="icon-sm"
          className="rounded-full"
          aria-label="Remove from this list"
          title="Remove from this list"
          onClick={() => (indexes.length > 1 ? setConfirming(true) : remove())}
        >
          <Trash2 />
        </Button>
      )}
      <Button
        size="sm"
        className="rounded-full"
        disabled={playable.length === 0}
        onClick={() => {
          void playLocalTracks(playable, { startIndex: 0 });
          clear();
        }}
      >
        <Play className="fill-current" /> Play
      </Button>
      <SongMenu tracks={tracks} label={songs} onNewPlaylist={onNewPlaylist} onDone={clear} />
      {confirming && (
        <ConfirmDialog
          title={`Remove ${songs} from this list?`}
          description="Your music files aren't deleted."
          action="Remove"
          onClose={() => setConfirming(false)}
          onConfirm={remove}
        />
      )}
    </div>
  );
}
