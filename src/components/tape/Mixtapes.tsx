import { useEffect, useMemo, useRef, useState } from "react";
import { CassetteTape, Circle, FileMusic, FileUp, Link, MoreHorizontal, Pencil, Play, Plus, RefreshCw, Share2, Square, Trash2, X } from "lucide-react";
import { useTrackFinder } from "@/components/library/useLibrary";
import { SwitchRow } from "@/components/settings/controls";
import { Cassette } from "@/components/tape/Cassette";
import { Ribbon } from "@/components/tape/Ribbon";
import { TapeEditor } from "@/components/tape/TapeEditor";
import { GiveWithMusic, KeepWithMusic } from "@/components/tape/TapeMusic";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToday } from "@/hooks/useToday";
import { calendarNow } from "@/lib/clock";
import { canPlayLocal, isAndroidRuntime } from "@/lib/runtime";
import { saveFile } from "@/lib/saveFile";
import { type Mixtape, newTape, readTapeFile, SIDE_NAMES, tapeFile, tapeSongs } from "@/lib/tape/mixtape";
import { occasionOf } from "@/lib/tape/occasion";
import { tapeLink } from "@/lib/tape/tapeLink";
import { canKeepTapeMusic, type ChosenTape, pickTape } from "@/lib/tape/tapeMusic";
import { isServerPath } from "@/lib/server/serverSong";
import { useAppStore } from "@/store/appStore";
import { useMessageStore } from "@/store/messageStore";
import { useTapeStore } from "@/store/tapeStore";
import { useAskedWindow } from "@/store/windowStore";

const MAX_FILE = 200_000;
const fileName = (label: string, ending: string) => `${label.replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim().slice(0, 60) || "mixtape"}.${ending}`;
const fail = (err: unknown) => useMessageStore.getState().showError((err as Error).message);

const RecordDot = () => <Circle className="fill-[#e5484d] text-[#e5484d]" />;
/** The phone's own player doesn't say exactly where a song was skipped. */
const canRecordTape = () => canPlayLocal() && !isAndroidRuntime();

/** A tape that was begun and not saved yet. */
function DraftCard({ tape, onEdit }: { tape: Mixtape; onEdit: () => void }) {
  const { keepDraft, dropDraft, record, stopRecording } = useTapeStore.getState();
  const recording = useTapeStore((s) => s.recording?.id === tape.id);
  const empty = tape.sides[0].length === 0 ? 0 : tape.sides[1].length === 0 ? 1 : null;
  const canRecord = canRecordTape();
  const songs = tape.sides.flat().length;
  const name = tape.label.trim() || "your mixtape";
  const discard = () => {
    dropDraft(tape.id);
    useMessageStore.getState().show("Discarded the mixtape", { undo: () => keepDraft(tape) });
  };
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-3xl border border-dashed p-4">
      <Cassette tape={tape} className="mx-auto w-full max-w-60 opacity-70" />
      <div className="min-w-0 flex-1 text-center">
        {tape.label.trim() && <h3 className="break-words text-sm font-semibold">{tape.label}</h3>}
        <p className="text-xs text-muted-foreground">{recording ? "Recording" : "Not saved yet"}, {songs} {songs === 1 ? "song" : "songs"}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {recording ? (
          <Button size="sm" className="rounded-full" onClick={stopRecording}><Square className="fill-current" /> Stop</Button>
        ) : (
          <Button size="sm" className="rounded-full" aria-label={`Go on with ${name}`} onClick={onEdit}><Pencil /> Go on</Button>
        )}
        {!recording && canRecord && empty !== null && <Button variant="outline" size="sm" className="rounded-full" onClick={() => record(tape, empty)}><RecordDot /> Record side {SIDE_NAMES[empty]}</Button>}
        <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label={`Discard ${name}`} title="Discard" onClick={discard}><Trash2 /></Button>
      </div>
    </li>
  );
}

/** `occasion` is what's special about it today. */
function TapeCard({ tape, occasion, onEdit }: { tape: Mixtape; occasion: string | null; onEdit: () => void }) {
  const finder = useTrackFinder();
  const deck = useTapeStore((s) => (s.deck?.id === tape.id ? s.deck : null));
  const hasDraft = useTapeStore((s) => s.drafts.some((t) => t.id === tape.id));
  const { play, remove, turnOver, eject } = useTapeStore.getState();
  const songs = tape.sides.flat();
  const files = useTapeStore((s) => s.files);
  const found = useMemo(() => tapeSongs(tape.sides.flat(), finder, files), [tape, finder, files]);
  const here = found.filter(Boolean).length;
  const paths = found.map((t) => (t && !isServerPath(t.path) ? t.path : null));
  const [giving, setGiving] = useState(false);
  const share = async () => {
    try {
      if (await saveFile(fileName(tape.label, "glint-tape.json"), tapeFile(tape))) useMessageStore.getState().show("Mixtape saved as a file. Send it to someone with Glint, who hears it with their own copies of the songs.");
    } catch {
      useMessageStore.getState().showError("The file wasn't saved. Try another folder.");
    }
  };
  const copyLink = async () => {
    const { show, showError } = useMessageStore.getState();
    try {
      const link = await tapeLink(tape);
      if (!link) return showError("This mixtape has too many songs for a link. Save it as a file instead.");
      await navigator.clipboard.writeText(link);
      show("Link copied. It holds the whole mixtape without the music, and whoever opens it hears their own copies.");
    } catch {
      showError("The link couldn't be copied. Save the mixtape as a file instead.");
    }
  };
  const deleteIt = () => {
    try {
      const undo = remove(tape.id);
      useMessageStore.getState().show(`Deleted the mixtape “${tape.label}”`, { undo });
    } catch (err) {
      fail(err);
    }
  };
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-3xl border bg-card/50 p-4">
      <div className="relative mx-auto w-full max-w-60">
        <Cassette tape={tape} side={deck?.side ?? 0} isSideC={Boolean(deck?.extra)} />
        {occasion && <Ribbon />}
      </div>
      <div className="min-w-0 flex-1 text-center">
        <h3 className="break-words text-sm font-semibold">{tape.label || "Untitled"}</h3>
        {occasion && <p className="text-xs font-medium text-primary">{occasion}</p>}
        {tape.note && <p className="line-clamp-2 text-sm italic">“{tape.note}”</p>}
        <p className="text-xs text-muted-foreground">{songs.length} {songs.length === 1 ? "song" : "songs"}{here < songs.length && `, ${here} on this device`}</p>
        {hasDraft && <p className="text-xs text-primary">Has changes that aren't saved yet</p>}
      </div>
      <div className="flex items-center justify-center gap-2">
        {deck && tape.sides[deck.side === 0 ? 1 : 0].length === 0 ? (
          <Button size="sm" variant="secondary" className="rounded-full" onClick={eject}><X /> Take it out</Button>
        ) : deck ? (
          <Button size="sm" className="rounded-full" onClick={turnOver}><RefreshCw /> Turn to side {SIDE_NAMES[deck.side === 0 ? 1 : 0]}</Button>
        ) : (
          <Button size="sm" className="rounded-full" disabled={here === 0} aria-label={`Play ${tape.label}`} onClick={() => void play(tape.id, 0)}><Play className="fill-current" /> Play side A</Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" className="rounded-full" aria-label={`Options for ${tape.label}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {!deck && tape.sides[1].length > 0 && <DropdownMenuItem onSelect={() => void play(tape.id, 1)}><Play /> Play side B</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => window.setTimeout(onEdit)}><Pencil /> Change it</DropdownMenuItem>
            {songs.length > 0 && <DropdownMenuItem onSelect={() => void copyLink()}><Link /> Copy a link to share</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => void share()}><Share2 /> Save as a file to share</DropdownMenuItem>
            {canKeepTapeMusic() && paths.some(Boolean) && <DropdownMenuItem onSelect={() => window.setTimeout(() => setGiving(true))}><FileMusic /> Save with the music</DropdownMenuItem>}
            <DropdownMenuItem onSelect={deleteIt}><Trash2 /> Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {giving && <GiveWithMusic tape={tape} name={fileName(tape.label, "glinttape")} paths={paths} onClose={() => setGiving(false)} />}
    </li>
  );
}

/** Tapes with two sides, made here or opened from a file that someone sent. */
export function Mixtapes() {
  const tapes = useTapeStore((s) => s.tapes);
  const auto = useTapeStore((s) => s.auto);
  const drafts = useTapeStore((s) => s.drafts);
  const begun = drafts.filter((d) => !tapes.some((t) => t.id === d.id));
  const surprises = useAppStore((s) => s.surprises);
  const today = useToday();
  // Once a year, a tape that's for someone lies on top of the others
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sorted = useMemo(() => tapes.map((tape) => ({ tape, occasion: surprises ? occasionOf(tape, calendarNow()) : null })), [tapes, surprises, today]);
  const cardOf = ({ tape, occasion }: (typeof sorted)[number]) => <TapeCard key={tape.id} tape={tape} occasion={occasion} onEdit={() => setEditing(drafts.find((d) => d.id === tape.id) ?? tape)} />;
  const [editing, setEditing] = useState<Mixtape | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const make = () => setEditing(newTape(Date.now(), crypto.randomUUID()));
  const recording = useTapeStore((s) => s.recording !== null);
  const recordLive = () => {
    useTapeStore.getState().record(newTape(Date.now(), crypto.randomUUID()), 0);
    useMessageStore.getState().show("Recording. Everything you play goes on side A, and skipping ends a song there.");
  };
  useAskedWindow({ tape: make });
  useEffect(() => void useTapeStore.getState().findFiles(), []);
  const [chosen, setChosen] = useState<ChosenTape | null>(null);
  const keep = (tape: Mixtape) => {
    useTapeStore.getState().save(tape);
    useMessageStore.getState().show(`Opened the mixtape “${tape.label || "Untitled"}”`);
  };
  const choose = async () => {
    if (!canKeepTapeMusic()) return input.current?.click();
    try {
      const picked = await pickTape();
      if (!picked) return;
      if (picked.songs > 0) setChosen(picked);
      else keep(picked.tape);
    } catch (err) {
      fail(err);
    }
  };
  const open = async (file: File) => {
    try {
      if (file.size > MAX_FILE) throw new Error("This file isn't a mixtape from Glint.");
      keep(readTapeFile(await file.text(), Date.now(), crypto.randomUUID()));
    } catch (err) {
      fail(err);
    }
  };
  return (
    <section aria-labelledby="fy-tapes" className="space-y-3">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 px-1">
        <h2 id="fy-tapes" className="text-lg font-semibold tracking-tight">Mixtapes</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="rounded-full" onClick={() => void choose()}><FileUp /> Open a file</Button>
          {canRecordTape() && <Button variant="outline" size="sm" className="rounded-full" title="Everything you play from now on goes on the tape" disabled={recording} onClick={recordLive}><RecordDot /> Record live</Button>}
          {tapes.length + begun.length > 0 && <Button size="sm" className="rounded-full" onClick={make}><Plus /> New mixtape</Button>}
        </div>
        <input
          ref={input}
          type="file"
          accept={isAndroidRuntime() ? undefined : ".json,application/json"}
          className="hidden"
          aria-label="Mixtape file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // so the same file can be chosen again
            if (file) void open(file);
          }}
        />
      </div>
      {tapes.length + begun.length === 0 ? (
        <div className="fy-empty">
          <CassetteTape aria-hidden className="h-7 w-7 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Make someone a mixtape</p>
            <p className="text-sm text-muted-foreground">Fill both sides of a 60 or 90 minute tape, write the label, and turn it over halfway. {canKeepTapeMusic() ? "You can share it as a link, or as a file with the music in it." : "You can share it as a link or a file, without the music."}</p>
          </div>
          <Button size="sm" className="rounded-full" onClick={make}><Plus /> New mixtape</Button>
        </div>
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {sorted.filter((t) => t.occasion).map(cardOf)}
            {begun.map((tape) => <DraftCard key={tape.id} tape={tape} onEdit={() => setEditing(tape)} />)}
            {sorted.filter((t) => !t.occasion).map(cardOf)}
          </ul>
          <div className="max-w-md px-1"><SwitchRow label="Turn over by itself" desc="Side B starts on its own, without anyone turning the tape." checked={auto} onChange={useTapeStore.getState().setAuto} /></div>
        </>
      )}
      {chosen && <KeepWithMusic chosen={chosen} onClose={() => setChosen(null)} />}
      {editing && <TapeEditor start={editing} onClose={() => setEditing(null)} onReopen={setEditing} />}
    </section>
  );
}
