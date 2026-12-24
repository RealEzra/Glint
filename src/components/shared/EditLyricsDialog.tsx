import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Search } from "lucide-react";
import { Segmented, SettingRow } from "@/components/settings/controls";
import { SongTiming } from "@/components/settings/LyricsTiming";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLyrics } from "@/hooks/useLyrics";
import { lyricsSourceName, readLocalLyrics } from "@/lib/lyrics/localLyrics";
import { type LyricsVersion, searchLyrics } from "@/lib/lyrics/lrclib";
import { type ChosenLyrics, findSong, rankVersions, searchWords, toLrc } from "@/lib/lyrics/songLyrics";
import { cn, formatDuration } from "@/lib/utils";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";
import { useSongLyricsStore } from "@/store/songLyricsStore";

/** Finds other lyrics for the playing song, or takes the person's own. */
export function EditLyricsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const track = usePlayerStore((s) => s.track);
  return (
    <Dialog open={open && Boolean(track)} onOpenChange={onOpenChange}>
      {open && track && <Editor playing={track} onClose={() => onOpenChange(false)} />}
    </Dialog>
  );
}

function Editor({ playing, onClose }: { playing: CompanionTrack; onClose: () => void }) {
  // The next song may start while someone is still typing, so this stays with the one it was opened for
  const [song] = useState(playing);
  const [tab, setTab] = useState<"search" | "own">("search");
  const [error, setError] = useState<string | null>(null);
  const { data: current } = useLyrics(song);
  const chosen = useSongLyricsStore((s) => findSong(s.songs, song)?.lyrics ?? null);
  const choose = useSongLyricsStore((s) => s.choose);

  const use = (lyrics: ChosenLyrics | null, done = true) => {
    try {
      choose(song, lyrics);
      if (done) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <DialogContent className="flex max-h-[85vh] max-w-xl flex-col">
      <DialogHeader>
        <DialogTitle className="pr-6 leading-tight">Lyrics for {song.title}</DialogTitle>
        <DialogDescription>
          {chosen?.source === "none" ? "Hidden for this song." : current ? `Now from ${lyricsSourceName(current)}. Changes only affect this song.` : "None found yet."}
        </DialogDescription>
      </DialogHeader>
      {current && current.syncedLines.length > 0 && (
        <SettingRow label="Timing for this song" desc="Use this when the words come too early or too late.">
          <SongTiming song={song} wide />
        </SettingRow>
      )}
      <Segmented
        label="How to change the lyrics"
        options={[{ id: "search", label: "Find others" }, { id: "own", label: "Write or paste" }]}
        value={tab}
        onChange={setTab}
      />
      {tab === "search" ? (
        <FindOthers song={song} usedId={current && !current.source ? current.id : null} onUse={(v) => use({ source: "lrclib", id: v.id, text: v.text, instrumental: v.instrumental })} />
      ) : (
        <WriteOwn start={current ? toLrc(current) : ""} onSave={(text) => use({ source: "own", text })} />
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2 border-t border-border/60 pt-3">
        {chosen && <Button variant="ghost" size="sm" onClick={() => use(null, false)}>Go back to automatic</Button>}
        {chosen?.source !== "none" && <Button variant="ghost" size="sm" onClick={() => use({ source: "none" })}>Hide lyrics for this song</Button>}
      </div>
    </DialogContent>
  );
}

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
  const versions = rankVersions(search.data ?? [], song.durationMs);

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
            {versions.map((v) => <Version key={v.id} version={v} songMs={song.durationMs} used={v.id === usedId} onUse={() => onUse(v)} />)}
          </ul>
        )}
      </div>
    </>
  );
}

function Version({ version: v, songMs, used, onUse }: { version: LyricsVersion; songMs: number; used: boolean; onUse: () => void }) {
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
      </div>
      <Button variant={used ? "ghost" : "outline"} size="sm" className="shrink-0" disabled={used} onClick={onUse}>{used ? "In use" : "Use"}</Button>
    </li>
  );
}

function WriteOwn({ start, onSave }: { start: string; onSave: (text: string) => void }) {
  const [text, setText] = useState(start);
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
            : "Put a time in front of each line, such as [01:23.45], to make the lyrics follow the song."}
        </p>
        <Button size="sm" className="shrink-0" disabled={!read || text === start} onClick={() => onSave(text)}>Save</Button>
      </div>
    </>
  );
}
