import { useMemo, useState } from "react";
import { Check, Copy, ListPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { playedAsText, sortPlayed, useJamPlayed } from "@/store/jamPlayedStore";

const DAY = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const songs = (n: number) => `${n.toLocaleString()} ${n === 1 ? "song" : "songs"}`;

function summary(have: number, all: number): string {
  if (have === all) return all === 1 ? "One song played, and you have it." : `${songs(all)} played, and you have all of them.`;
  if (have === 0) return all === 1 ? "One song played, but you don't have it." : `${songs(all)} played, but you don't have any of them.`;
  return `You have ${have.toLocaleString()} of the ${songs(all)} that played.`;
}

/** Saves the songs of a Jam that someone has, and gives them the names of the others. */
function KeepDialog({ onClose }: { onClose: () => void }) {
  const { songs: all, startedAt } = useJamPlayed();
  const library = useLibraryStore((s) => s.tracks);
  const { have, rest } = useMemo(() => sortPlayed(all, library), [all, library]);
  const [name, setName] = useState(() => `Jam, ${DAY.format(startedAt)}`);
  const [saved, setSaved] = useState(0);
  const [copied, setCopied] = useState<"" | "copied" | "failed">("");

  const save = () => {
    if (!name.trim() || !useLibraryStore.getState().createPlaylist(name, have)) return;
    useMessageStore.getState().show(`Saved ${songs(have.length)} as “${name.trim()}”`);
    setSaved(have.length);
    // The other names are still there to copy
    if (rest.length === 0) onClose();
  };
  const copy = () => navigator.clipboard.writeText(playedAsText(rest)).then(() => setCopied("copied"), () => setCopied("failed"));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Keep the Jam's songs</DialogTitle>
          <DialogDescription>{summary(have.length, all.length)}</DialogDescription>
        </DialogHeader>
        {have.length > 0 && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <Input autoFocus value={name} maxLength={100} aria-label="Playlist name" placeholder="Playlist name" onChange={(e) => setName(e.target.value)} />
            <Button type="submit" size="sm" disabled={!name.trim() || saved === have.length}>
              {saved === have.length ? <><Check /> Saved</> : <><ListPlus /> {rest.length > 0 ? `Save the songs you have (${have.length} of ${all.length})` : `Save ${songs(have.length)}`}</>}
            </Button>
          </form>
        )}
        {rest.length > 0 && (
          <section className="min-w-0 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-medium">Songs you don't have</h3>
              <Button variant="outline" size="sm" onClick={() => void copy()}>{copied === "copied" ? <><Check /> Copied</> : <><Copy /> Copy as text</>}</Button>
            </div>
            <ul tabIndex={0} aria-label="Songs you don't have" className="max-h-52 select-text space-y-1 overflow-y-auto rounded-xl border px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {rest.map((s, i) => <li key={i} className="wrap-anywhere">{s.title}{s.artist && <span className="text-muted-foreground"> · {s.artist}</span>}</li>)}
            </ul>
            {copied === "failed" && <p role="status" className="text-xs text-destructive">Couldn't copy the list. Select the text instead.</p>}
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** While the Jam runs. */
export function JamKeepButton() {
  const any = useJamPlayed((s) => s.songs.length > 0);
  const [open, setOpen] = useState(false);
  if (!any) return null;
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}><ListPlus /> Keep the songs</Button>
      {open && <KeepDialog onClose={() => setOpen(false)} />}
    </>
  );
}

/** After a Jam, for as long as nobody closes it or another Jam begins. */
export function JamKeepCard() {
  const { songs: played, startedAt, forget } = useJamPlayed();
  const [open, setOpen] = useState(false);
  if (played.length === 0) return null;
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border py-3 pr-2 pl-4 text-sm">
      <span className="min-w-0 flex-1">{songs(played.length)} played in your Jam on {DAY.format(startedAt)}.</span>
      <Button size="sm" className="shrink-0" onClick={() => setOpen(true)}><ListPlus /> Keep {played.length === 1 ? "it" : "them"}</Button>
      <Button variant="ghost" size="icon-sm" className="shrink-0 rounded-full" aria-label="Forget the Jam's songs" onClick={forget}><X /></Button>
      {open && <KeepDialog onClose={() => setOpen(false)} />}
    </div>
  );
}
