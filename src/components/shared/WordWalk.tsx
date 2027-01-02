import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { ListPlus, RotateCcw, Waypoints, X } from "lucide-react";
import { NameDialog } from "@/components/library/NameDialog";
import { LocalCover } from "@/components/library/LocalCover";
import { useTrackFinder } from "@/components/library/useLibrary";
import { Button } from "@/components/ui/button";
import { useLyrics } from "@/hooks/useLyrics";
import { jumpTo } from "@/lib/local/playFrom";
import { lyricsPosition } from "@/lib/lyrics/tapTiming";
import { itemAt } from "@/lib/lyrics/timeline";
import { allWords, loadWords, readLibraryWords, useWordStore } from "@/lib/lyrics/wordStore";
import { plainWords, wordsKey } from "@/lib/lyrics/findWords";
import { findWalks, leaveAt, linePieces, pickWalk, type WalkHit } from "@/lib/lyrics/wordWalk";
import { canPlayLocal } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { libraryCopy } from "@/store/djStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { useWordWalkStore } from "@/store/wordWalkStore";

const LOOK_MS = 100;
/** The song that comes gets a moment to open. */
const AHEAD_MS = 250;
/** The word itself, and not its end. */
const BEFORE_LINE_MS = 400;
/** By itself, it stays this long with each song. */
const STAY_MS = 14_000;

/** Whether words of this song can lead to others. */
export function useWordWalk() {
  const track = usePlayerStore((s) => s.track);
  const hasLibrary = useLibraryStore((s) => s.tracks.length > 1);
  const { data } = useLyrics(track, Boolean(track));
  const { on, start, stop } = useWordWalkStore();
  return { can: canPlayLocal() && hasLibrary && Boolean(data?.syncedLines.length), on, start, stop };
}

const rest = () => new Promise((done) => window.setTimeout(done));

/** For the words of a song, where else they're sung. Looks again when more lyrics were read. */
function useWalks(keys: ReadonlySet<string>, song: string | null) {
  const finder = useTrackFinder();
  const version = useWordStore((s) => s.version);
  const [walks, setWalks] = useState<{ song: string | null; byWord: Map<string, WalkHit[]> } | null>(null);
  useEffect(() => void loadWords().then(() => readLibraryWords(useLibraryStore.getState().tracks)), []);
  useEffect(() => {
    let gone = false;
    const counts = (s: WalkHit["song"]) => {
      if (s.key === song) return false;
      const track = finder.findSong(s.title, s.artist, s.durationMs);
      return Boolean(track && !track.missing);
    };
    void loadWords()
      .then(() => findWalks(keys, allWords(), counts, rest, () => gone))
      .then((byWord) => !gone && setWalks({ song, byWord }));
    return () => void (gone = true);
  }, [keys, song, finder, version]);
  return { finder, walks: walks?.song === song ? walks.byWord : null };
}

/** The lyrics, where a click on a word goes on with another song that sings it too. */
export function WordWalk({ onEnd }: { onEnd: () => void }) {
  const track = usePlayerStore((s) => s.track);
  const offsetMs = useAppStore((s) => s.lyricsOffsetMs);
  const { data, isLoading } = useLyrics(track, Boolean(track));
  const lines = useMemo(() => (data?.syncedLines ?? []).filter((l) => l.text && l.text !== "♪").map((l) => ({ timeMs: l.timeMs, text: l.text, pieces: linePieces(l.text) })), [data]);
  const keys = useMemo(() => new Set(lines.flatMap((l) => l.pieces.flatMap((p) => p.key ?? []))), [lines]);
  const { finder, walks } = useWalks(keys, track ? wordsKey(track) : null);
  const { steps, wanders, setWanders, step, clear } = useWordWalkStore();
  const [at, setAt] = useState(-1);
  const [going, setGoing] = useState<{ key: string; text: string; hit: WalkHit; leave: number; song: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const since = useRef(Date.now());
  useEffect(() => {
    since.current = Date.now();
    setGoing(null);
  }, [track?.id]);

  const position = () => lyricsPosition(usePlayerStore.getState(), offsetMs, Date.now());
  const go = (key: string, text: string) => {
    const visited = new Set(steps.map((s) => wordsKey(s.track)));
    const hit = pickWalk(walks?.get(key) ?? [], visited, Math.random);
    if (!hit || !track) return;
    const now = position();
    setGoing({ key, text, hit, leave: usePlayerStore.getState().isPlaying ? leaveAt(lines.map((l) => l.timeMs), now) : now, song: track.id });
  };
  const latest = useRef({ go, going, walks, lines, wanders });
  latest.current = { go, going, walks, lines, wanders };

  useEffect(() => {
    const timer = window.setInterval(() => {
      const { go, going, walks, lines, wanders } = latest.current;
      const player = usePlayerStore.getState();
      const now = position();
      const line = itemAt(lines, now);
      setAt(line);
      if (going) {
        if (now < going.leave - AHEAD_MS) return;
        setGoing(null);
        const { song, timeMs } = going.hit;
        const next = finder.findSong(song.title, song.artist, song.durationMs);
        if (!next || player.track?.id !== going.song) return;
        step(libraryCopy(player.track, finder), next, going.text);
        void jumpTo(next, Math.max(0, timeMs - BEFORE_LINE_MS));
      } else if (wanders && walks && player.isPlaying && Date.now() - since.current > STAY_MS) {
        const taken = new Set(useWordWalkStore.getState().steps.map((s) => s.word && plainWords(s.word)));
        const words = lines[line]?.pieces.filter((p) => p.key && walks.has(p.key) && !taken.has(p.key)) ?? [];
        // The rarest word says the most
        words.sort((a, b) => walks.get(a.key!)!.length - walks.get(b.key!)!.length);
        if (words.length > 0) go(words[0].key!, words[0].text);
      }
    }, LOOK_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finder, offsetMs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("[role=dialog][data-state=open]")) return;
      e.preventDefault();
      onEnd();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onEnd]);

  const list = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const still = document.documentElement.dataset.reduceMotion === "true";
    list.current?.children[Math.max(0, at)]?.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
  }, [at, lines]);
  const row = useRef<HTMLOListElement | null>(null);
  useEffect(() => void row.current?.scrollTo({ left: row.current.scrollWidth }), [steps.length]);

  const waits = going && finder.findSong(going.hit.song.title, going.hit.song.artist, going.hit.song.durationMs);
  const status = waits ? `On to “${waits.title}”` : !walks || isLoading ? "Looking through your other songs' lyrics" : lines.length === 0 ? "This song has no timed lyrics. Play another one to walk on." : walks.size === 0 ? "No other song with lyrics sings these words. It gets better with more lyrics." : "Click a word, and another song that sings it goes on from there.";
  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col">
      <div className="lyrics-fade min-h-0 flex-1 overflow-y-auto">
        <div ref={list} role="group" aria-label="Lyrics to walk from" className="play-lyrics walk-lyrics mx-auto max-w-5xl px-5 sm:px-10">
          {lines.map((line, i) => (
            <p key={`${line.timeMs}-${i}`} data-now={i === at || undefined}>
              {line.pieces.map(({ text, key }, k) => {
                const hits = key ? walks?.get(key) : undefined;
                return hits ? (
                  <button key={k} type="button" data-heard={going?.key === key || undefined} style={{ "--many": Math.min(1, hits.length / 12) } as CSSProperties} title={hits.length === 1 ? "In 1 other song" : `In ${hits.length.toLocaleString()} other songs`} onClick={() => go(key!, text)}>{text}</button>
                ) : <span key={k}>{text}</span>;
              })}
            </p>
          ))}
        </div>
      </div>

      <section aria-label="Your walk" className="play-tray mx-auto mb-4 w-[calc(100%-2.5rem)] max-w-[59rem]">
        {steps.length > 0 && (
          <ol ref={row} aria-label="Songs of this walk" className="walk-steps">
            {steps.map(({ track: song, word }, i) => (
              <li key={i}>
                {word && <span className="walk-word">{word}</span>}
                <span className="walk-song" data-now={i === steps.length - 1 || undefined}><LocalCover track={song} className="h-7 w-7 rounded-md text-xs" /> <span className="truncate">{song.title}</span></span>
              </li>
            ))}
          </ol>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <p role="status" className="min-w-0 flex-1 basis-60 px-1 text-sm text-foreground/80">{status}</p>
          <Button size="sm" variant={wanders ? "secondary" : "ghost"} aria-pressed={wanders} title="Picks a word by itself every few lines" className="rounded-full" onClick={() => setWanders(!wanders)}><Waypoints /> By itself</Button>
          {steps.length > 1 && <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setSaving(true)}><ListPlus /> Save as playlist</Button>}
          {steps.length > 0 && <Button size="sm" variant="ghost" className="rounded-full" onClick={clear}><RotateCcw /> Start over</Button>}
          <Button size="sm" variant="ghost" className="rounded-full" onClick={onEnd}><X /> Done</Button>
        </div>
      </section>
      {saving && (
        <NameDialog
          title="Save as playlist"
          initial={`From ${steps[0].track.title} to ${steps[steps.length - 1].track.title}`}
          action="Save"
          onClose={() => setSaving(false)}
          onSubmit={(name) => useLibraryStore.getState().createPlaylist(name, steps.map((s) => s.track)) && useMessageStore.getState().show(`Saved as “${name}”`)}
        />
      )}
    </div>
  );
}
