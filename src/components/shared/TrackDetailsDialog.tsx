import { useMemo, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, RotateCw, ScrollText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SongCreditsDialog, useHasCredits } from "@/components/shared/SongCreditsDialog";
import { canLookUpCredits, useOnlineBpm } from "@/hooks/useOnlineCredits";
import { useSongFile } from "@/hooks/useSongFile";
import { useLyrics } from "@/hooks/useLyrics";
import { useEstimatedBpm } from "@/lib/audio/beatSync";
import { useAudioVisualizerStore } from "@/lib/audio/systemAudioVisualizer";
import { playedMs } from "@/lib/history/types";
import { lyricsSourceName } from "@/lib/lyrics/localLyrics";
import { EQUALIZER_BANDS, EQUALIZER_PRESETS } from "@/lib/local/sound";
import { measuredOf } from "@/lib/local/measured";
import { audioRows, type DetailRow, tagRows, toCamelot } from "@/lib/local/trackDetails";
import type { CreditedSong } from "@/lib/credits/creditsFm";
import { isAndroidRuntime } from "@/lib/runtime";
import { formatDuration } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useExtrasStore } from "@/store/extrasStore";
import { usePlayerStore } from "@/store/playerStore";

interface TrackDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Part of Stats for nerds: everything Glint knows about the playing song. */
export function TrackDetailsDialog({ open, onOpenChange }: TrackDetailsDialogProps) {
  const [credits, setCredits] = useState(false);
  const closeCredits = () => {
    setCredits(false);
    onOpenChange(false);
  };
  return (
    <>
      <Dialog open={open && !credits} onOpenChange={onOpenChange}>
        {open && !credits && <Details onCredits={() => setCredits(true)} />}
      </Dialog>
      <SongCreditsDialog open={open && credits} onOpenChange={closeCredits} />
    </>
  );
}

function Details({ onCredits }: { onCredits: () => void }) {
  const track = usePlayerStore((s) => s.track);
  const sourceLabel = usePlayerStore((s) => s.sourceLabel);
  const localActive = usePlayerStore((s) => s.localActive);
  const localPlaying = usePlayerStore((s) => s.localPlaying);
  const { path, file } = useSongFile();
  const hasCredits = useHasCredits();
  const lyrics = useLyrics(track);
  const estimatedBpm = useEstimatedBpm((s) => s.bpm);
  const wantsOnline = useAppStore((s) => s.nerdCredits) && canLookUpCredits();
  const listeningHistory = useExtrasStore((s) => s.listeningHistory);
  const playbackSpeed = useAppStore((s) => s.playbackSpeed);
  const equalizerOn = useAppStore((s) => s.equalizerOn);
  const equalizerGains = useAppStore((s) => s.equalizerGains);
  const evenVolume = useAppStore((s) => s.evenVolume);
  const crossfade = useAppStore((s) => s.crossfade);
  const beatSync = useAppStore((s) => s.beatSync);
  const audioCaptureActive = useAudioVisualizerStore((s) => s.active);

  const historyRows = useMemo((): DetailRow[] => {
    if (!track) return [];
    const plays = listeningHistory.filter((r) => r.trackId === track.id);
    if (plays.length === 0) return [];
    const totalMs = plays.reduce((sum, r) => sum + playedMs(r), 0);
    const withCompletion = plays.filter(
      (r) => typeof r.listenedMs === "number" && r.durationMs > 0
    );
    const avgCompletion =
      withCompletion.length > 0
        ? Math.round(
            (withCompletion.reduce(
              (sum, r) => sum + Math.min(1, r.listenedMs! / r.durationMs),
              0
            ) /
              withCompletion.length) *
              100
          )
        : null;
    let firstAt = plays[0].playedAt;
    let lastAt = plays[0].playedAt;
    for (const r of plays) {
      if (r.playedAt < firstAt) firstAt = r.playedAt;
      if (r.playedAt > lastAt) lastAt = r.playedAt;
    }
    const fmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
    return [
      ["Plays", String(plays.length)],
      ["Total time", formatDuration(totalMs)],
      ...(avgCompletion !== null ? [["Avg. completion", `${avgCompletion}%`] as DetailRow] : []),
      ["First heard", fmt.format(new Date(firstAt))],
      ["Last played", fmt.format(new Date(lastAt))],
    ];
  }, [listeningHistory, track]);

  if (!track) return null;

  // Glint can only change the sound of songs that it plays itself
  const ownSoundRows: DetailRow[] = [
    ["Playback speed", `${Number(playbackSpeed.toFixed(2))}×`],
    ["Equalizer", formatEqualizerSummary(equalizerOn, equalizerGains)],
    [
      "Volume leveling",
      evenVolume === "off"
        ? "Off"
        : `On (${evenVolume === "album" ? "Album" : "Song"} ReplayGain)`,
    ],
    ...(isAndroidRuntime() ? [] : [["Crossfade", crossfade > 0 ? `${crossfade}s` : "Off"] as DetailRow]),
  ];
  const dspRows: DetailRow[] = [
    ...(localActive ? ownSoundRows : []),
    [
      "Audio capture",
      audioCaptureActive ? `Active · Beat sync ${beatSync ? "on" : "off"}` : "Off",
    ],
  ];

  const song: CreditedSong = { title: track.title, artist: track.artist, album: track.album, isrc: file.data?.isrc ?? null };
  const playing = localPlaying();
  const measured = playing && measuredOf(playing);
  const measuredRows: DetailRow[] = [
    ...(measured?.bpm ? [["BPM", String(Math.round(measured.bpm))] as DetailRow] : []),
    ...(measured?.lufs != null ? [["Loudness", `${measured.lufs.toFixed(1)} LUFS`] as DetailRow] : []),
  ];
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
        <DialogTitle className="truncate pr-6 leading-tight">Song details</DialogTitle>
        <DialogDescription className="truncate">{track.title} · {track.artist}</DialogDescription>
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
      {historyRows.length > 0 && <Section title="Your history" rows={historyRows} />}
      <Section title="Audio & DSP" rows={dspRows} />
      {file.data && (
        <>
          <Section title="Audio" rows={audioRows(file.data)} />
          <Section title="Song" rows={tagRows(file.data)} empty="This file has no BPM, key or release details." />
        </>
      )}
      {file.isError && <p role="alert" className="text-sm text-destructive">Glint couldn't read this file's details.</p>}
      {measuredRows.length > 0 && <Section title="Measured by Glint" rows={measuredRows} />}
      {!wantsOnline && !file.isLoading && !file.data?.bpm && !measured?.bpm && <EstimatedBpmSection />}
      {wantsOnline && !file.isLoading && !(file.data?.bpm && file.data.key) && <OnlineBpmSection song={song} estimate={!file.data?.bpm && !measured?.bpm} />}
      {hasCredits && <Button variant="outline" size="sm" className="justify-self-start" onClick={onCredits}><ScrollText /> Credits</Button>}
      {!path && (
        <p className="text-xs text-muted-foreground">
          {wantsOnline ? "Audio quality comes" : estimatedBpm ? "Exact BPM, key and audio quality come" : "BPM, key and audio quality come"} from the music file, so {wantsOnline ? "it only shows" : "they only show"} for songs from your library{isAndroidRuntime() ? "" : " or files you open in the desktop app"}.
          {!wantsOnline && canLookUpCredits() && " To look up BPM and key for any song, go to Settings > General."}
        </p>
      )}
    </DialogContent>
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

/** With `estimate`, songs without a BPM online get an estimated one. */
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
  const title = "BPM and key from ReccoBeats";
  if (online.isFetching || online.isError) return <OnlineStatus title={title} online={online} />;
  const found = online.data;
  if (!found) return <Section title={title} rows={[]} empty="ReccoBeats doesn't have this song." />;
  const camelot = toCamelot(found.key);
  const keyText = found.key && camelot ? `${found.key} (${camelot})` : found.key;
  return (
    <Section
      title={title}
      rows={[...(found.bpm ? [["BPM", String(found.bpm)] as DetailRow] : []), ...(keyText ? [["Key", keyText] as DetailRow] : [])]}
    />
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

function formatEqualizerSummary(on: boolean, gains: number[]): string {
  if (!on) return "Off";
  const preset = EQUALIZER_PRESETS.find(
    (p) => p.gains.length === gains.length && p.gains.every((g, i) => Math.abs(g - gains[i]) < 0.05)
  );
  const active = gains
    .map((db, i) => ({ hz: EQUALIZER_BANDS[i], db }))
    .filter((b) => Math.abs(b.db) >= 0.1);
  if (active.length === 0) return "On (Flat)";
  if (preset && preset.id !== "flat") {
    return `On (${preset.label} · ${active.length} ${active.length === 1 ? "band" : "bands"})`;
  }
  const top = [...active]
    .sort((a, b) => Math.abs(b.db) - Math.abs(a.db))
    .slice(0, 3)
    .map((b) => {
      const label = b.hz >= 1000 ? `${b.hz / 1000}k` : `${b.hz}`;
      const sign = b.db > 0 ? "+" : "";
      return `${label}Hz ${sign}${Math.round(b.db)}dB`;
    })
    .join(", ");
  return `On (${top}${active.length > 3 ? ` +${active.length - 3}` : ""})`;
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
