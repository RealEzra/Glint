import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ExternalLink, Loader2, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { canLookUpCredits, useOnlineBpm, useOnlineCredits } from "@/hooks/useOnlineCredits";
import { useLyrics } from "@/hooks/useLyrics";
import { useEstimatedBpm } from "@/lib/audio/beatSync";
import { useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { lyricsSourceName } from "@/lib/lyrics/localLyrics";
import { canReadSongFiles, readTrackDetails } from "@/lib/local/songFile";
import { audioRows, creditRows, type DetailRow, tagRows } from "@/lib/local/trackDetails";
import type { CreditedSong } from "@/lib/credits/musicbrainz";
import { isAndroidRuntime, isMainWindow, openExternalUrl } from "@/lib/runtime";
import { formatDuration } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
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
  const path = localActive && (isMainWindow() || isAndroidRuntime()) && canReadSongFiles() ? track?.queueUid : undefined;
  const file = useQuery({
    queryKey: ["track-details", path],
    queryFn: () => readTrackDetails(path!),
    enabled: Boolean(path),
    // Tags can be edited between looks
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const lyrics = useLyrics(track);
  const estimatedBpm = useEstimatedBpm((s) => s.bpm);
  const wantsOnline = useAppStore((s) => s.nerdCredits) && canLookUpCredits();
  if (!track) return null;

  const song: CreditedSong = { title: track.title, artist: track.artist, album: track.album, durationMs: track.durationMs, isrc: file.data?.isrc ?? null, fromFile: localActive };
  const lyricsText = lyrics.isLoading
    ? "Looking..."
    : lyrics.isError
    ? "Couldn't look them up"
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
      {!wantsOnline && !file.isLoading && !file.data?.bpm && <EstimatedBpmSection />}
      {/* The file may know the song's exact code, so it's read first */}
      {wantsOnline && !file.isLoading && (
        <>
          {!(file.data?.bpm && file.data.key) && <OnlineBpmSection song={song} estimate={!file.data?.bpm} />}
          <OnlineCreditsSection song={song} />
        </>
      )}
      {!path && (
        <p className="text-xs text-muted-foreground">
          {wantsOnline ? "Audio quality comes" : estimatedBpm ? "Exact BPM, key, credits and audio quality come" : "BPM, key, credits and audio quality come"} from the music file, so {wantsOnline ? "it only shows" : "they only show"} for songs from your library{isAndroidRuntime() ? "" : " or files you open in the desktop app"}.
          {!wantsOnline && canLookUpCredits() && " To look up BPM, key and credits for any song, go to Settings > System."}
        </p>
      )}
    </DialogContent>
  );
}

function OnlineCreditsSection({ song }: { song: CreditedSong }) {
  const online = useOnlineCredits(song);
  const title = "Credits from MusicBrainz";
  if (online.isFetching || online.isError) return <OnlineStatus title={title} online={online} />;
  const found = online.data;
  if (!found) return <Section title={title} rows={[]} empty="MusicBrainz has no sure match for this song." />;
  const { credits, firstReleased, url } = found;
  return (
    <div className="space-y-2">
      <Section
        title={title}
        rows={[
          ...credits.map(({ role, names }): DetailRow => [role, names.join(", ")]),
          ...(firstReleased ? [["First released", firstReleased] as DetailRow] : []),
        ]}
        empty="Nobody has added credits for this song yet."
      />
      <Button variant="outline" size="sm" onClick={() => void openExternalUrl(url)}><ExternalLink /> Open in MusicBrainz</Button>
    </div>
  );
}

/** Only for songs whose BPM isn't in the file or online. */
function EstimatedBpmSection() {
  const bpm = useEstimatedBpm((s) => s.bpm);
  const listening = useAudioVisualizerStore((s) => s.active);
  return (
    <Section
      title="BPM estimated from the sound"
      rows={bpm ? [["BPM", `About ${bpm}`]] : []}
      empty={listening ? "Listening for a steady beat." : "To estimate it, turn on React to the music in Settings > Visualizer."}
    />
  );
}

/** With `estimate`, songs GetSongBPM has no BPM for get an estimated one. */
function OnlineBpmSection({ song, estimate }: { song: CreditedSong; estimate: boolean }) {
  const online = useOnlineBpm(song);
  return (
    <>
      <OnlineBpm online={online} />
      {estimate && !online.isFetching && !online.data?.bpm && <EstimatedBpmSection />}
    </>
  );
}

function OnlineBpm({ online }: { online: ReturnType<typeof useOnlineBpm> }) {
  const title = "BPM and key from GetSongBPM";
  if (online.isFetching || online.isError) return <OnlineStatus title={title} online={online} />;
  const found = online.data;
  if (!found) return <Section title={title} rows={[]} empty="GetSongBPM doesn't have this song." />;
  return (
    <div className="space-y-2">
      <Section
        title={title}
        rows={[...(found.bpm ? [["BPM", String(found.bpm)] as DetailRow] : []), ...(found.key ? [["Key", found.key] as DetailRow] : [])]}
      />
      {/* GetSongBPM asks for this link in return for its data */}
      <Button variant="outline" size="sm" onClick={() => void openExternalUrl(found.url)}><ExternalLink /> Open in GetSongBPM</Button>
    </div>
  );
}

function OnlineStatus({ title, online }: { title: string; online: Pick<UseQueryResult, "isFetching" | "error" | "refetch"> }) {
  if (online.isFetching) {
    return (
      <section className="space-y-1.5" role="status">
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Looking...</p>
      </section>
    );
  }
  return (
    <section className="space-y-1.5">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="flex items-center justify-between gap-4">
        <p role="alert" className="text-sm text-muted-foreground">{online.error instanceof Error ? online.error.message : String(online.error)}</p>
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => void online.refetch()}><RotateCw /> Try again</Button>
      </div>
    </section>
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
