import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Download, Loader2, Search, Share2 } from "lucide-react";
import { Segmented, SettingRow } from "@/components/settings/controls";
import { SongTiming } from "@/components/settings/LyricsTiming";
import { ShareLyricsDialog } from "@/components/shared/ShareLyricsDialog";
import { TapTiming } from "@/components/shared/TapTiming";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLyrics } from "@/hooks/useLyrics";
import { agreedTiming } from "@/lib/lyrics/agreedTiming";
import { lyricsSourceName, readLocalLyrics } from "@/lib/lyrics/localLyrics";
import { type LyricLine, type LyricsResult, type LyricsVersion, searchLyrics } from "@/lib/lyrics/lrclib";
import { lyricsFile } from "@/lib/lyrics/lyricsFile";
import { canShare } from "@/lib/lyrics/shareLyrics";
import { type ChosenLyrics, findSong, rankVersions, searchWords, toLrc } from "@/lib/lyrics/songLyrics";
import { linesToTap, type TapTimes } from "@/lib/lyrics/tapTiming";
import { hasDesktopPages, isMainWindow } from "@/lib/runtime";
import { saveFile } from "@/lib/saveFile";
import { cn, formatDuration } from "@/lib/utils";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";
import { useMessageStore } from "@/store/messageStore";
import { useSongLyricsStore } from "@/store/songLyricsStore";

/** What was shared since Glint started, so nobody shares the same twice. */
const shared = new Set<string>();

/** Finds other lyrics for the playing song, or takes the person's own. */
export function EditLyricsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const track = usePlayerStore((s) => s.track);
  /** Words or taps that aren't saved yet. */
  const unsaved = useRef(false);
  const [asking, setAsking] = useState(false);
  const close = () => onOpenChange(false);
  return (
    <>
      <Dialog open={open && Boolean(track)} onOpenChange={(next) => (!next && unsaved.current ? setAsking(true) : onOpenChange(next))}>
        {open && track && <Editor playing={track} onUnsaved={(is) => (unsaved.current = is)} onClose={close} />}
      </Dialog>
      {open && asking && (
        <ConfirmDialog
          title="Discard your changes?"
          description="The words and timing you haven't saved will be lost."
          action="Discard"
          permanent
          onConfirm={close}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}

function Editor({ playing, onUnsaved, onClose }: { playing: CompanionTrack; onUnsaved: (is: boolean) => void; onClose: () => void }) {
  // The next song may start while someone is still typing, so this stays with the one it was opened for
  const [song] = useState(playing);
  const [tab, setTab] = useState<"search" | "own" | "tap">("search");
  const [error, setError] = useState<string | null>(null);
  const { data: current } = useLyrics(song);
  const chosen = useSongLyricsStore((s) => findSong(s.songs, song)?.lyrics ?? null);
  const choose = useSongLyricsStore((s) => s.choose);

  const start = current ? toLrc(current) : "";
  // What's written here can also be tapped along to before it's saved
  const [written, setWritten] = useState<string | null>(null);
  const words = written ?? start;
  const lines = useMemo(() => linesToTap(words), [words]);
  // Times belong to these exact lines
  const wordsKey = lines.join("\n");
  const [taps, setTaps] = useState<{ words: string; times: TapTimes }>({ words: "", times: [] });
  const times = taps.words === wordsKey ? taps.times : [];
  const hasWork = times.length > 0 || (written !== null && written !== start);
  useEffect(() => {
    onUnsaved(hasWork);
    return () => onUnsaved(false);
  });
  const saveTaps = (synced: LyricLine[]) =>
    use({ source: "own", text: toLrc({ id: 0, trackName: "", artistName: "", instrumental: false, syncedLines: synced, plainLyrics: null }) });

  const use = (lyrics: ChosenLyrics | null, stay = false) => {
    try {
      choose(song, lyrics);
      setError(null);
      if (!lyrics) return;
      useMessageStore.getState().show(lyrics?.source === "none" ? `Lyrics are hidden for “${song.title}”` : `Saved the lyrics for “${song.title}”`);
      if (!stay) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const [sharing, setSharing] = useState(false);
  const [path] = useState(() => (isMainWindow() && usePlayerStore.getState().localActive ? song.queueUid : undefined));
  const save = async (lyrics: LyricsResult) => {
    try {
      const { name, text } = lyricsFile({ ...song, path }, lyrics);
      if (await saveFile(name, text)) useMessageStore.getState().show("Saved the lyrics as a file");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <DialogContent
      className="flex max-h-[85vh] max-w-xl flex-col overflow-y-auto"
      // A tap that misses the button shouldn't throw away the ones before it
      onInteractOutside={(e) => hasWork && e.preventDefault()}
    >
      <DialogHeader>
        <DialogTitle className="pr-6 leading-tight">Change lyrics</DialogTitle>
        <DialogDescription>
          {song.title}: {chosen?.source === "none" ? "hidden for this song." : current ? `now from ${lyricsSourceName(current)}. Changes only affect this song.` : "none found yet."}
        </DialogDescription>
      </DialogHeader>
      {current && current.syncedLines.length > 0 && (
        <SettingRow label="Timing for this song" desc="Use this when the words come too early or too late.">
          <SongTiming song={song} wide />
        </SettingRow>
      )}
      <Segmented
        label="How to change the lyrics"
        options={[{ id: "search", label: "Find others" }, { id: "own", label: "Write or paste" }, { id: "tap", label: "Tap the timing" }]}
        value={tab}
        onChange={setTab}
      />
      {tab === "search" ? (
        <FindOthers song={song} usedId={current && !current.source ? current.id : null} onUse={(v) => use({ source: "lrclib", id: v.id, text: v.text, instrumental: v.instrumental }, true)} />
      ) : tab === "own" ? (
        <WriteOwn start={start} text={words} setText={setWritten} onSave={(text) => use({ source: "own", text })} />
      ) : (
        <TapTiming song={song} lines={lines} times={times} setTimes={(next) => setTaps({ words: wordsKey, times: next })} onSave={saveTaps} />
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2 border-t border-border/60 pt-3">
        {chosen && <Button variant="ghost" size="sm" onClick={() => use(null)}>Go back to automatic</Button>}
        {chosen?.source !== "none" && <Button variant="ghost" size="sm" onClick={() => use({ source: "none" })}>Hide lyrics for this song</Button>}
        {current && !current.instrumental && <Button variant="ghost" size="sm" onClick={() => void save(current)}><Download /> Save as a file</Button>}
        {/* LRCLIB doesn't take them from a web page */}
        {hasDesktopPages() && canShare(current) && (
          <Button variant="ghost" size="sm" disabled={shared.has(start)} onClick={() => setSharing(true)}><Share2 /> {shared.has(start) ? "Shared" : "Share with everyone"}</Button>
        )}
      </div>
      {sharing && canShare(current) && (
        <ShareLyricsDialog
          song={song}
          lyrics={current}
          onShared={() => {
            shared.add(start);
            useMessageStore.getState().show(`Shared the lyrics for “${song.title}”. Thank you!`);
          }}
          onClose={() => setSharing(false)}
        />
      )}
    </DialogContent>
  );
}

/** Stays open after a choice, since those words can be wrong too. */
function FindOthers({ song, usedId, onUse }: { song: CompanionTrack; usedId: number | null; onUse: (version: LyricsVersion) => void }) {
  const [words, setWords] = useState(() => searchWords(song));
  const [asked, setAsked] = useState(words);
  const search = useQuery({
    queryKey: ["lyrics-search", asked],
    queryFn: () => searchLyrics(asked),
    enabled: Boolean(asked.title),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const { versions, agreed } = useMemo(() => {
    const versions = rankVersions(search.data ?? [], song.durationMs);
    return { versions, agreed: agreedTiming(versions, song.durationMs, usedId) };
  }, [search.data, song.durationMs, usedId]);

  return (
    <>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setAsked({ title: words.title.trim(), artist: words.artist.trim() });
        }}
      >
        <Input aria-label="Title" placeholder="Title" value={words.title} onChange={(e) => setWords({ ...words, title: e.target.value })} className="min-w-32 flex-1" />
        <Input aria-label="Artist" placeholder="Artist" value={words.artist} onChange={(e) => setWords({ ...words, artist: e.target.value })} className="min-w-32 flex-1" />
        <Button type="submit" variant="outline" disabled={!words.title.trim() || search.isFetching}>
          {search.isFetching ? <Loader2 className="animate-spin" /> : <Search />} Search
        </Button>
      </form>
      <div className="min-h-32 overflow-y-auto" aria-busy={search.isFetching}>
        {search.isError ? (
          <p role="alert" className="text-sm text-muted-foreground">Glint couldn't reach LRCLIB. Try again in a moment.</p>
        ) : search.isSuccess && versions.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing found. Try a shorter title, or paste the lyrics yourself.</p>
        ) : (
          <ul className="space-y-2">
            {versions.map((v) => <Version key={v.id} version={v} songMs={song.durationMs} used={v.id === usedId} agreed={agreed?.id === v.id} othersLaterMs={agreed?.laterMs.get(v.id)} onUse={() => onUse(v)} />)}
          </ul>
        )}
      </div>
    </>
  );
}

interface VersionProps {
  version: LyricsVersion;
  songMs: number;
  used: boolean;
  /** Most other uploads have the same timing. */
  agreed: boolean;
  othersLaterMs?: number;
  onUse: () => void;
}

function Version({ version: v, songMs, used, agreed, othersLaterMs, onUse }: VersionProps) {
  const differs = songMs > 0 && v.durationMs > 0 && Math.abs(v.durationMs - songMs) > 3000;
  const first = v.instrumental ? "Instrumental" : v.firstLines;
  return (
    <li className={cn("flex items-center gap-3 rounded-xl border border-border/70 p-3", used && "border-primary/60")}>
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="truncate text-sm font-medium">{v.title} <span className="font-normal text-muted-foreground">by {v.artist}</span></p>
        <p className="truncate text-xs text-muted-foreground">{first}</p>
        <p className="truncate text-xs text-muted-foreground">
          {!v.instrumental && (v.synced ? "Synced" : "Not synced")}
          {!v.instrumental && v.durationMs > 0 && " · "}
          {v.durationMs > 0 && <span className={cn(differs && "text-amber-500")}>{formatDuration(v.durationMs)}{differs && `, your song is ${formatDuration(songMs)}`}</span>}
          {v.album && ` · ${v.album}`}
        </p>
        {agreed && <p className="flex items-center gap-1 text-xs text-primary"><Check aria-hidden className="h-3.5 w-3.5 shrink-0" /> Most uploads agree on this timing</p>}
        {used && othersLaterMs !== undefined && <p className="text-xs text-muted-foreground">Most uploads are {(Math.abs(othersLaterMs) / 1000).toFixed(1)} s {othersLaterMs > 0 ? "later" : "earlier"}</p>}
      </div>
      <Button variant={used ? "ghost" : "outline"} size="sm" className={cn("shrink-0", used && "cursor-default opacity-50")} aria-disabled={used} onClick={used ? undefined : onUse}>{used ? "In use" : "Use"}</Button>
    </li>
  );
}

function WriteOwn({ start, text, setText, onSave }: { start: string; text: string; setText: (text: string) => void; onSave: (text: string) => void }) {
  const read = readLocalLyrics({ file: text, tags: null });
  const timed = read?.syncedLines.length ?? 0;
  return (
    <>
      <textarea
        aria-label="Lyrics"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"[00:12.50]First line\n[00:16.00]Second line"}
        spellCheck={false}
        className="min-h-56 flex-1 resize-none rounded-xl border border-input bg-transparent p-3 font-mono text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <div className="flex items-center justify-between gap-4">
        <p role="status" className="text-xs text-muted-foreground">
          {timed > 0
            ? `${timed} timed ${timed === 1 ? "line" : "lines"}. They follow the song.`
            : "To make the lyrics follow the song, open Tap the timing, or put a time in front of each line, such as [01:23.45]."}
        </p>
        <Button size="sm" className="shrink-0" disabled={!read || text === start} onClick={() => onSave(text)}>Save</Button>
      </div>
    </>
  );
}
