import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Sparkles, X } from "lucide-react";
import { type Option, SuggestBox } from "@/components/foryou/SuggestBox";
import { useTrackFinder } from "@/components/library/useLibrary";
import { Segmented } from "@/components/settings/controls";
import { Cassette } from "@/components/tape/Cassette";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { allAnswers, suggest } from "@/lib/foryou/quiz";
import { planQueue } from "@/lib/foryou/smartDj";
import { toRef } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";
import { fillTape, fitsSide, isBlank, MAX_LABEL, MAX_NOTE, type Mixtape, moveSong, type Side, SIDE_NAMES, sideMs, sideRoom, TAPE_COLORS, TAPE_MINUTES, tapeSongs } from "@/lib/tape/mixtape";
import { cn, formatDuration } from "@/lib/utils";
import { prepareSongs } from "@/store/djStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { useTapeStore } from "@/store/tapeStore";

function SideList({ tape, side, onChange }: { tape: Mixtape; side: Side; onChange: (tape: Mixtape) => void }) {
  const finder = useTrackFinder();
  const files = useTapeStore((s) => s.files);
  const songs = tape.sides[side];
  const found = useMemo(() => tapeSongs(songs, finder, files), [songs, finder, files]);
  const used = sideMs(songs);
  const room = sideRoom(tape.minutes);
  const remove = (index: number) => {
    const sides: Mixtape["sides"] = [...tape.sides];
    sides[side] = songs.filter((_, i) => i !== index);
    onChange({ ...tape, sides });
  };
  return (
    <section aria-label={`Side ${SIDE_NAMES[side]}`} className="min-w-0 space-y-2 rounded-2xl border p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold">Side {SIDE_NAMES[side]}</h3>
        <p className={cn("text-xs tabular-nums", used > room ? "text-destructive" : "text-muted-foreground")}>{used > room ? `${formatDuration(used - room)} too long` : `${formatDuration(room - used)} left`}</p>
      </div>
      <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full" style={{ width: `${Math.min(100, (used / room) * 100)}%`, background: used > room ? "var(--destructive)" : tape.color }} /></div>
      {songs.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">Nothing here yet</p> : (
        <ol className="-mx-1">
          {songs.map((song, i) => (
            <li key={`${song.path} ${i}`} className="group flex items-center gap-1 rounded-lg px-1 hover:bg-accent/40">
              <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{i + 1}</span>
              <div className="min-w-0 flex-1 py-1 pl-1.5">
                <p className={cn("truncate text-sm", !found[i] && "text-muted-foreground line-through")} title={found[i] ? undefined : "Not in your library"}>{song.title}</p>
                <p className="truncate text-xs text-muted-foreground">{song.artist}{(song.fromMs || song.toMs) && `, ${formatDuration(song.fromMs ?? 0)} to ${formatDuration(song.toMs ?? song.durationMs)}`}</p>
              </div>
              <Button variant="ghost" size="icon-sm" aria-label={`Move ${song.title} up`} onClick={() => onChange(moveSong(tape, side, i, -1))}><ArrowUp /></Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Move ${song.title} down`} onClick={() => onChange(moveSong(tape, side, i, 1))}><ArrowDown /></Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Remove ${song.title}`} onClick={() => remove(i)}><X /></Button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Puts songs on both sides of a tape. Mount it only while it's open. Every change is kept as a draft until it's saved. */
export function TapeEditor({ start, onClose, onReopen }: { start: Mixtape; onClose: () => void; onReopen: (tape: Mixtape) => void }) {
  const [tape, setTape] = useState(start);
  const [side, setSide] = useState<Side>(0);
  const [filling, setFilling] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tracks = useLibraryStore((s) => s.tracks);
  const playlists = useLibraryStore((s) => s.playlists);
  const finder = useTrackFinder();
  const options = useMemo((): (Option & { search: string; track: LocalTrack })[] => allAnswers(tracks.filter((t) => !t.missing), "sound"), [tracks]);
  const size = tape.sides[0].length + tape.sides[1].length;
  const tooLong = tape.sides.some((s) => sideMs(s) > sideRoom(tape.minutes));
  const isNew = !useTapeStore.getState().tapes.some((t) => t.id === start.id);
  const { keepDraft, dropDraft, drafts } = useTapeStore.getState();
  const put = (next: Mixtape) => {
    setTape(next);
    if (isNew && isBlank(next)) dropDraft(next.id);
    else keepDraft(next);
  };
  const change = (next: Mixtape) => {
    put(next);
    setSaid(null);
  };
  const changed = drafts.some((t) => t.id === tape.id);
  /** Escape and a click beside the window are quickly done by mistake. */
  const close = () => {
    onClose();
    if (changed) useMessageStore.getState().show("This mixtape isn't saved yet. It waits for you under Mixtapes.");
  };
  const discard = () => {
    onClose();
    if (!changed) return;
    dropDraft(tape.id);
    useMessageStore.getState().show(isNew ? "Discarded the mixtape" : "Discarded your changes", {
      undo: () => {
        keepDraft(tape);
        onReopen(tape);
      },
    });
  };

  const add = (track: LocalTrack) => {
    const other: Side = side === 0 ? 1 : 0;
    const to = fitsSide(tape.sides[side], track, tape.minutes) ? side : fitsSide(tape.sides[other], track, tape.minutes) ? other : null;
    if (to === null) return setSaid(`“${track.title}” doesn't fit on this tape anymore.`);
    const sides: Mixtape["sides"] = [...tape.sides];
    sides[to] = [...sides[to], toRef(track)];
    put({ ...tape, sides });
    setSaid(to === side ? null : `“${track.title}” went on side ${SIDE_NAMES[to]}, since it didn't fit on side ${SIDE_NAMES[side]}.`);
  };
  const fill = (songs: LocalTrack[]) => {
    const { sides, left } = fillTape(songs, tape.minutes, tape.sides);
    put({ ...tape, sides });
    setSaid(left > 0 ? `${left} ${left === 1 ? "song" : "songs"} didn't fit on the tape.` : null);
  };
  const fillByItself = async () => {
    setFilling(true);
    try {
      const { songs } = await prepareSongs();
      // Each side is a little journey of its own
      const plan = planQueue(songs, { arc: "wave", minutes: 120, seed: Math.floor(Math.random() * 1e9), now: Date.now() });
      const { sides } = fillTape(plan.map((s) => s.track), tape.minutes, tape.sides);
      change({ ...tape, sides });
    } finally {
      setFilling(false);
    }
  };
  const save = () => {
    try {
      useTapeStore.getState().save({ ...tape, label: tape.label.trim() || "Untitled", note: tape.note.trim() });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        // With a tape that has a label, or on a touchscreen, a text field would only bring up the keyboard
        onOpenAutoFocus={(e) => {
          if (!start.label && !window.matchMedia("(pointer: coarse)").matches) return;
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
        // First it clears the song field
        onEscapeKeyDown={(e) => {
          const field = e.target as HTMLInputElement | null;
          if (field?.role === "combobox" && field.value) e.preventDefault();
        }}
        className="flex max-h-[calc(100dvh-2rem)] max-w-3xl flex-col gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isNew ? "New mixtape" : "Change the mixtape"}</DialogTitle>
          <DialogDescription>Two sides, a fixed length, and your handwriting on the label.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-5">
          <Cassette tape={tape} side={side} className="mx-auto w-52 shrink-0" />
          <div className="min-w-60 flex-1 space-y-3">
            <Input value={tape.label} maxLength={MAX_LABEL} aria-label="Label" placeholder="What's on the label?" onChange={(e) => change({ ...tape, label: e.target.value })} />
            <Input value={tape.note} maxLength={MAX_NOTE} aria-label="Note" placeholder="A few words for whoever gets it (optional)" onChange={(e) => change({ ...tape, note: e.target.value })} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Segmented label="Length" options={TAPE_MINUTES.map((m) => ({ id: String(m), label: `${m} min` }))} value={String(tape.minutes)} onChange={(m) => change({ ...tape, minutes: m === "90" ? 90 : 60 })} />
              <div role="group" aria-label="Color" className="flex gap-1.5">
                {TAPE_COLORS.map((color, i) => (
                  <button key={color} type="button" aria-label={`Color ${i + 1}`} aria-pressed={tape.color === color} onClick={() => change({ ...tape, color })} className="h-7 w-7 cursor-pointer rounded-full ring-offset-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-foreground" style={{ background: color }} />
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented label="Add to" options={[{ id: "0", label: "Side A" }, { id: "1", label: "Side B" }]} value={String(side)} onChange={(s) => setSide(s === "1" ? 1 : 0)} />
            <Button variant="outline" size="sm" disabled={filling} onClick={() => void fillByItself()}>{filling ? <Loader2 className="animate-spin" /> : <Sparkles />} Fill it for me</Button>
            {playlists.some((p) => !p.rules && p.tracks.length > 0) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" size="sm">From a playlist</Button></DropdownMenuTrigger>
                <DropdownMenuContent className="max-h-72 overflow-y-auto">
                  {playlists.filter((p) => !p.rules && p.tracks.length > 0).map((p) => (
                    <DropdownMenuItem key={p.id} onSelect={() => fill(finder.resolve(p.tracks).flatMap(({ track }) => (track && !track.missing ? [track] : [])))}>{p.name}</DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <SuggestBox autoFocus={false} label="Add a song" placeholder={`Add a song to side ${SIDE_NAMES[side]}`} find={(typed) => suggest(options, typed, 5)} onPick={(o) => add(o.track)} />
          <p role="status" className="text-sm text-muted-foreground">{said}</p>
        </div>
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <SideList tape={tape} side={0} onChange={change} />
          <SideList tape={tape} side={1} onChange={change} />
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex items-center justify-end gap-2">
          {tooLong && <p className="mr-auto text-sm text-destructive">One side is too long. Remove a song, or take a longer tape.</p>}
          <Button variant="ghost" onClick={discard}>{changed ? "Discard" : "Cancel"}</Button>
          <Button disabled={size === 0 || tooLong} onClick={save}>Save mixtape</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
