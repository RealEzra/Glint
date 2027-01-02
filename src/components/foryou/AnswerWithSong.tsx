import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Clapperboard, Loader2, MessageCircle, MicVocal, Play, RefreshCw, Shuffle, Square } from "lucide-react";
import { canFilm, MomentsVideo } from "@/components/foryou/MomentsVideo";
import { tintStyle } from "@/components/foryou/tint";
import { LocalCover } from "@/components/library/LocalCover";
import { useTrackFinder } from "@/components/library/useLibrary";
import { useVideoConfig } from "@/components/shared/LyricVideo";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { type AnswerLine, AnswerPlayer } from "@/lib/foryou/answerPlayer";
import { MOST_IN_VIDEO } from "@/lib/foryou/momentsVideo";
import type { Moment } from "@/lib/foryou/moments";
import { toRef } from "@/lib/local/playlists";
import type { LocalTrack } from "@/lib/local/types";
import { type AnswerPart, chooseHits, findAnswer, hitPart, MOST_TYPED, splitLine } from "@/lib/lyrics/answer";
import type { SongWords } from "@/lib/lyrics/findWords";
import { allWords, loadWords, readLibraryWords } from "@/lib/lyrics/wordStore";
import { isDemoMode, isMainWindow } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

const EXAMPLES = ["Where are you?", "I miss you", "See you tonight", "I can't sleep"];

interface Said {
  parts: AnswerPart[];
  chosen: (number | null)[];
}

interface SungLine extends AnswerLine {
  /** Which part of the sentence it says. */
  part: number;
  text: string;
}

const rest = () => new Promise((done) => window.setTimeout(done));

function Answer() {
  const finder = useTrackFinder();
  const offsetMs = useAppStore((s) => s.lyricsOffsetMs);
  const [typed, setTyped] = useState("");
  const [said, setSaid] = useState<Said | null>(null);
  const [looking, setLooking] = useState(false);
  const [now, setNow] = useState(-1);
  const [filming, setFilming] = useState<{ moment: Moment; track: LocalTrack }[] | null>(null);
  const player = useRef<AnswerPlayer | null>(null);
  /** Goes up with each sentence, so a slow answer doesn't come after a newer one. */
  const turn = useRef(0);
  const hears = isMainWindow() || isDemoMode();

  useEffect(() => {
    void loadWords().then(() => readLibraryWords(useLibraryStore.getState().tracks));
    return () => void turn.current++;
  }, []);
  useEffect(() => {
    if (!hears) return;
    const mine = new AnswerPlayer(setNow, () => useMessageStore.getState().showError("One of the songs can't be opened right now."));
    player.current = mine;
    const stop = usePlayerStore.subscribe((s, before) => s.isPlaying && !before.isPlaying && mine.stop());
    return () => {
      stop();
      mine.close();
      player.current = null;
    };
  }, [hears]);

  const trackOf = (song: SongWords) => {
    const track = finder.findSong(song.title, song.artist, song.durationMs);
    return track && !track.missing ? track : null;
  };
  const lines = useMemo(() => (said?.parts ?? []).flatMap(({ hits }, part): SungLine[] => {
    const hit = hits[said!.chosen[part] ?? -1];
    const track = hit && trackOf(hit.song);
    const when = track && hitPart(hit, track.durationMs, offsetMs);
    return when ? [{ part, track, ...when, text: hit.song.lines.slice(hit.from, hit.to + 1).join(" ") }] : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [said, finder, offsetMs]);
  const videoConfig = useVideoConfig(lines.some(canFilm));
  const playing = now >= 0 ? lines[now]?.part : undefined;

  const play = (which: AnswerLine[]) => {
    const main = usePlayerStore.getState();
    if (main.isPlaying) void main.togglePlay();
    player.current?.play(which);
  };
  const change = (next: Said) => {
    player.current?.stop();
    setSaid(next);
  };
  const say = async (sentence: string) => {
    if (!sentence.trim()) return;
    const mine = ++turn.current;
    player.current?.stop();
    setLooking(true);
    await loadWords();
    const parts = await findAnswer(sentence, allWords(), (song) => trackOf(song) !== null, rest, () => mine !== turn.current);
    if (!parts || mine !== turn.current) return;
    setLooking(false);
    setSaid({ parts, chosen: chooseHits(parts, Math.random) });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void say(typed);
  };
  const other = (part: number) => change({ ...said!, chosen: said!.chosen.map((n, i) => (i === part && n !== null ? (n + 1) % said!.parts[i].hits.length : n)) });
  const film = () => {
    player.current?.stop();
    setFilming(lines.filter(canFilm).slice(0, MOST_IN_VIDEO).map(({ track, startMs, lengthMs, text, part }) => ({ track, moment: { ...toRef(track), id: String(part), startMs, lengthMs, note: text, createdAt: 0 } })));
  };
  const choices = said?.parts.some((p) => p.hits.length > 1);

  return (
    <>
      <div className="pr-9">
        <h2 className="text-lg font-bold">Say it with songs</h2>
        <p className="text-sm opacity-85">Type something, and your songs sing it, one line after another.</p>
      </div>
      <form className="flex gap-2" onSubmit={submit}>
        <Input autoFocus value={typed} maxLength={MOST_TYPED} onChange={(e) => setTyped(e.target.value)} aria-label="What your songs should say" placeholder="Where are you?" className="fy-field h-11 min-w-0 flex-1" />
        <button type="submit" className="fy-button fy-button-big" disabled={!typed.trim() || looking}>{looking ? <Loader2 className="animate-spin" /> : <MicVocal />} Sing it</button>
      </form>
      {!said && !looking && (
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((text) => <button key={text} type="button" className="fy-chip" onClick={() => (setTyped(text), void say(text))}>{text}</button>)}
        </div>
      )}
      {said && (
        <>
          <ol aria-label="The answer" className="min-h-0 space-y-2 overflow-y-auto" aria-busy={looking || undefined}>
            {said.parts.map(({ text, hits }, part) => {
              const line = lines.find((l) => l.part === part);
              if (!line) return (
                <li key={part} className="rounded-2xl border border-dashed border-white/35 px-4 py-3 text-sm">
                  <span className="font-semibold">{text}</span> <span className="opacity-80">Nobody in your library sings this.</span>
                </li>
              );
              const [before, words, after] = splitLine(line.text, text);
              return (
                <li key={part} className="fy-sung flex items-center gap-3 rounded-2xl p-2 pr-3" data-on={playing === part || undefined}>
                  <LocalCover track={line.track} className="h-12 w-12 shrink-0 rounded-lg" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-base leading-snug"><span className="opacity-70">{before}</span><span className="font-bold">{words}</span><span className="opacity-70">{after}</span></span>
                    <span className="block truncate text-xs opacity-85">{line.track.title} · {line.track.artist}</span>
                  </span>
                  {hits.length > 1 && <button type="button" className="fy-icon-button" aria-label={`Another song for “${text}”`} title="Another song" onClick={() => other(part)}><RefreshCw /></button>}
                  {hears && <button type="button" className="fy-icon-button" aria-label={`Play only “${text}”`} title="Play only this line" onClick={() => play([line])}><Play className="fill-current" /></button>}
                </li>
              );
            })}
          </ol>
          <p role="status" className="sr-only">{looking ? "Looking through your lyrics" : `${lines.length} of ${said.parts.length} parts are sung`}</p>
          {lines.length === 0 && <p className="text-sm opacity-85">Try other words, or play more songs first. Glint can only use lyrics it has seen, and that have times.</p>}
          {lines.length > 0 && (
            <div className="flex flex-wrap justify-end gap-2">
              {choices && <button type="button" className="fy-button-soft" onClick={() => change({ ...said, chosen: chooseHits(said.parts, Math.random) })}><Shuffle /> Other songs</button>}
              {videoConfig && <button type="button" className="fy-button-soft" onClick={film}><Clapperboard /> Make a video</button>}
              {hears && (now >= 0
                ? <button type="button" className="fy-button" onClick={() => player.current?.stop()}><Square className="fill-current" /> Stop</button>
                : <button type="button" className="fy-button" onClick={() => play(lines)}><Play className="fill-current" /> Play it</button>)}
            </div>
          )}
        </>
      )}
      {filming && videoConfig && <MomentsVideo songs={filming} config={videoConfig} title="Your message as a video" firstChosen={MOST_IN_VIDEO} onClose={() => setFilming(null)} />}
    </>
  );
}

/** Type a sentence, and the library sings it. */
export function AnswerCard() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="fy-card fy-game-card sm:max-lg:col-span-2" style={tintStyle(null, "violet")}>
        <MessageCircle aria-hidden className="fy-game-icon" />
        <span className="relative min-w-0 text-left">
          <span className="block text-lg font-bold">Say it with songs</span>
          <span className="block text-sm opacity-90">Type a sentence, and your songs sing it line by line</span>
        </span>
      </button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="fy-card fy-game flex max-h-[calc(100dvh-2rem)] max-w-xl flex-col gap-4 border-0 outline-none" style={tintStyle(null, "violet")} onKeyDown={(e) => !e.ctrlKey && !e.metaKey && e.stopPropagation()}>
            <DialogTitle className="sr-only">Say it with songs</DialogTitle>
            <DialogDescription className="sr-only">Lines from your library that say your sentence.</DialogDescription>
            <Answer />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
