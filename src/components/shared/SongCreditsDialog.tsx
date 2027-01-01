import { useState } from "react";
import { Loader2, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { canLookUpCredits, useOnlineCredits } from "@/hooks/useOnlineCredits";
import { useSongFile, useSongPath } from "@/hooks/useSongFile";
import type { CreditedSong } from "@/lib/credits/creditsFm";
import { type CreditGroup, fillGroups, groupFileCredits } from "@/lib/credits/people";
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
  const { path, file } = useSongFile();
  const isOn = useAppStore((s) => s.onlineCredits);
  // "Just this song" ends with the song
  const [allowed, setAllowed] = useState<string | null>(null);
  if (!track) return null;

  const song: CreditedSong = { title: track.title, artist: track.artist, album: track.album, isrc: file.data?.isrc ?? null };
  const own = groupFileCredits(file.data?.credits ?? []);
  const canAsk = canLookUpCredits();
  const looksUp = canAsk && (isOn || allowed === track.id);
  return (
    <DialogContent className="max-h-[85vh] max-w-md overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="truncate pr-6 leading-tight">Credits</DialogTitle>
        <DialogDescription className="truncate">{track.title} · {track.artist}</DialogDescription>
      </DialogHeader>
      {file.isLoading && <Looking />}
      {file.isError && !looksUp && <p role="alert" className="text-sm text-destructive">Glint couldn't read this file's credits.</p>}
      {path && !canAsk && file.data && own.length === 0 && <p className="text-sm text-muted-foreground">This file has no credits.</p>}
      {/* The file may know the song's exact code, so it's read first */}
      {!file.isLoading && looksUp && <OnlineCredits song={song} own={own} />}
      {!file.isLoading && !looksUp && <People groups={own} source={own.length > 0 && "your music file"} />}
      {canAsk && !file.isLoading && !looksUp && <AskFirst onOnce={() => setAllowed(track.id)} />}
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
        <p className="text-sm text-muted-foreground">See who sings, plays, writes and produces. Glint sends the title, the artist and the song's code to credits.fm when you open Credits. You can turn it off in Settings &gt; General.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => turnOn(true)}>Turn on</Button>
        <Button size="sm" variant="outline" onClick={onOnce}>Just this song</Button>
      </div>
    </section>
  );
}

function OnlineCredits({ song, own }: { song: CreditedSong; own: CreditGroup[] }) {
  const online = useOnlineCredits(song);
  if (online.isFetching) return <Looking />;
  const found = online.data?.groups ?? [];
  const source = [found.length > 0 && "credits.fm", own.length > 0 && fillGroups(found, own).some((g) => own.includes(g)) && "your music file"].filter(Boolean).join(" and ");
  return (
    <>
      <People groups={fillGroups(found, own)} source={source} />
      {online.isError && (
        <div className="flex items-center justify-between gap-4">
          <p role="alert" className="text-sm text-muted-foreground">{online.error instanceof Error ? online.error.message : String(online.error)}</p>
          <Button variant="outline" size="sm" className="shrink-0" onClick={() => void online.refetch()}><RotateCw /> Try again</Button>
        </div>
      )}
      {!online.isError && !source && <p className="text-sm text-muted-foreground">No credits found for this song.</p>}
    </>
  );
}

const Looking = () => (
  <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Looking for credits...</p>
);

function People({ groups, source }: { groups: CreditGroup[]; source: string | false }) {
  return (
    <>
      {groups.map(({ title, people }) => (
        <section key={title} className="space-y-2">
          <h3 className="text-sm font-semibold">{title}</h3>
          <ul className="space-y-2">
            {people.map(({ name, roles }) => (
              <li key={name} className="select-text break-words">
                <p className="text-sm">{name}</p>
                {roles.length > 0 && <p className="text-xs text-muted-foreground">{roles.join(", ")}</p>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {source && <p className="text-xs text-muted-foreground">From {source}</p>}
    </>
  );
}
