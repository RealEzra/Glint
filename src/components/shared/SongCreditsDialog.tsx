import { useState } from "react";
import { ExternalLink, Loader2, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { canLookUpCredits, useOnlineCredits } from "@/hooks/useOnlineCredits";
import { useSongFile, useSongPath } from "@/hooks/useSongFile";
import type { CreditedSong } from "@/lib/credits/musicbrainz";
import { openExternalUrl } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** Whether there's anywhere to get credits from. The web player can neither read files nor look anything up. */
export function useHasCredits(): boolean {
  const path = useSongPath();
  return Boolean(path) || canLookUpCredits();
}

/** Who made the playing song. */
export function SongCreditsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <SongCredits />}
    </Dialog>
  );
}

function SongCredits() {
  const track = usePlayerStore((s) => s.track);
  const localActive = usePlayerStore((s) => s.localActive);
  const { path, file } = useSongFile();
  const isOn = useAppStore((s) => s.onlineCredits);
  // "Just this song" ends with the song
  const [allowed, setAllowed] = useState<string | null>(null);
  if (!track) return null;

  const song: CreditedSong = { title: track.title, artist: track.artist, album: track.album, durationMs: track.durationMs, isrc: file.data?.isrc ?? null, musicBrainzId: file.data?.musicBrainzId ?? null, fromFile: localActive };
  const credits = file.data?.credits ?? [];
  const release = [file.data?.label, file.data?.copyright].filter(Boolean);
  const canAsk = canLookUpCredits();
  return (
    <DialogContent className="max-h-[85vh] max-w-md overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="truncate pr-6 leading-tight">Credits</DialogTitle>
        <DialogDescription className="truncate">{track.title} · {track.artist}</DialogDescription>
      </DialogHeader>
      {file.isLoading && <Looking />}
      {credits.length > 0 && <People title={canAsk ? "From the music file" : undefined} credits={credits} />}
      {file.isError && <p role="alert" className="text-sm text-destructive">Glint couldn't read this file's credits.</p>}
      {path && !canAsk && file.data && credits.length === 0 && <p className="text-sm text-muted-foreground">This file has no credits.</p>}
      {/* The file may know the song's exact codes, so it's read first */}
      {canAsk && !file.isLoading && (isOn || allowed === track.id ? <OnlineCredits song={song} /> : <AskFirst onOnce={() => setAllowed(track.id)} />)}
      {release.length > 0 && <p className="select-text break-words text-xs text-muted-foreground">{release.join(" · ")}</p>}
    </DialogContent>
  );
}

/** Nothing is sent before someone agrees. */
function AskFirst({ onOnce }: { onOnce: () => void }) {
  const turnOn = useAppStore((s) => s.setOnlineCredits);
  return (
    <section className="space-y-3 rounded-xl border border-border/60 bg-muted/40 p-4">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">Look up credits online?</h3>
        <p className="text-sm text-muted-foreground">Sends the title, artist, album, length and the song's ID codes to MusicBrainz each time you open Credits. You can turn it off in Settings &gt; General.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => turnOn(true)}>Turn on</Button>
        <Button size="sm" variant="outline" onClick={onOnce}>Just this song</Button>
      </div>
    </section>
  );
}

function OnlineCredits({ song }: { song: CreditedSong }) {
  const online = useOnlineCredits(song);
  if (online.isFetching) return <Looking />;
  if (online.isError) {
    return (
      <div className="flex items-center justify-between gap-4">
        <p role="alert" className="text-sm text-muted-foreground">{online.error instanceof Error ? online.error.message : String(online.error)}</p>
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => void online.refetch()}><RotateCw /> Try again</Button>
      </div>
    );
  }
  const found = online.data;
  if (!found) return <p className="text-sm text-muted-foreground">MusicBrainz has no sure match for this song.</p>;
  return (
    <div className="space-y-3">
      {found.credits.length > 0 ? <People title="From MusicBrainz" credits={found.credits} /> : <p className="text-sm text-muted-foreground">Nobody has added credits for this song to MusicBrainz yet.</p>}
      <Button variant="outline" size="sm" onClick={() => void openExternalUrl(found.url)}><ExternalLink /> Open in MusicBrainz</Button>
    </div>
  );
}

const Looking = () => (
  <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Looking for credits...</p>
);

function People({ title, credits }: { title?: string; credits: { role: string; names: string[] }[] }) {
  return (
    <section className="space-y-3">
      {title && <h3 className="text-sm font-semibold">{title}</h3>}
      <dl className="space-y-2.5">
        {credits.map(({ role, names }) => (
          <div key={role}>
            <dt className="text-xs text-muted-foreground">{role}</dt>
            <dd className="select-text break-words text-sm">{names.join(", ")}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
