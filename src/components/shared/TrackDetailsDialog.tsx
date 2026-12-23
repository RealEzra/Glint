import { invoke } from "@tauri-apps/api/core";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLyrics } from "@/hooks/useLyrics";
import { lyricsSourceName } from "@/lib/lyrics/localLyrics";
import { audioRows, creditRows, type DetailRow, tagRows, type TrackDetails } from "@/lib/local/trackDetails";
import { isMainWindow } from "@/lib/runtime";
import { formatDuration } from "@/lib/utils";
import { usePlayerStore } from "@/store/playerStore";

interface TrackDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Part of Stats for nerds: everything Glint knows about the playing song. */
export function TrackDetailsDialog({ open, onOpenChange }: TrackDetailsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <Details />}
    </Dialog>
  );
}

function Details() {
  const track = usePlayerStore((s) => s.track);
  const sourceLabel = usePlayerStore((s) => s.sourceLabel);
  const localActive = usePlayerStore((s) => s.localActive);
  // Local songs use their path as the queue ID
  const path = localActive && isMainWindow() ? track?.queueUid : undefined;
  const file = useQuery({
    queryKey: ["track-details", path],
    queryFn: () => invoke<TrackDetails>("get_track_details", { path }),
    enabled: Boolean(path),
    // Tags can be edited between looks
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const lyrics = useLyrics(track);
  if (!track) return null;

  const lyricsText = lyrics.isLoading
    ? "Looking..."
    : !lyrics.data
    ? "None found"
    : lyrics.data.instrumental
    ? "Instrumental"
    : lyrics.data.syncedLines.length > 0
    ? `${lyrics.data.syncedLines.length} synced lines`
    : "Not synced";

  return (
    <DialogContent className="max-h-[85vh] max-w-md overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="truncate pr-6 leading-tight">{track.title}</DialogTitle>
        <DialogDescription className="truncate">{track.artist}</DialogDescription>
      </DialogHeader>
      <Section
        title="Playback"
        rows={[
          ["Source", sourceLabel],
          ...(track.album ? [["Album", track.album] as DetailRow] : []),
          ["Length", formatDuration(track.durationMs)],
          ["Lyrics", lyricsText],
          ...(lyrics.data ? [["Lyrics from", lyricsSourceName(lyrics.data)] as DetailRow] : []),
          ...(lyrics.data?.id ? [["LRCLIB ID", String(lyrics.data.id)] as DetailRow] : []),
        ]}
      />
      {file.data && (
        <>
          <Section title="Audio" rows={audioRows(file.data)} />
          <Section title="Song" rows={tagRows(file.data)} empty="This file has no BPM, key or release details." />
          <Section title="Credits" rows={creditRows(file.data)} empty="This file has no credits." />
        </>
      )}
      {file.isError && <p role="alert" className="text-sm text-destructive">Glint couldn't read this file's details.</p>}
      {!path && (
        <p className="text-xs text-muted-foreground">
          BPM, key, credits and audio quality come from the music file, so they only show for songs from your library or files you open in the desktop app.
        </p>
      )}
    </DialogContent>
  );
}

function Section({ title, rows, empty }: { title: string; rows: DetailRow[]; empty?: string }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-sm font-semibold">{title}</h3>
      {rows.length > 0 ? (
        <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-1 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 select-text break-words">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </section>
  );
}
