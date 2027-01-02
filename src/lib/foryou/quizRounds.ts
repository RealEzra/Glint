import { getDemoLibraryLyrics } from "@/lib/demo/demoLibrary";
import { knowsFirst, pickMonths } from "@/lib/foryou/firstHeard";
import { type Answer, answerFor, askedKey, canAsk, fillWrong, makeChoices, MIN_ROUNDS, pickCandidates, pickFinish, pickGroup, pickLines, type QuizMode, ROUNDS } from "@/lib/foryou/quiz";
import { seeded, shuffled } from "@/lib/foryou/random";
import { loadLocalCover } from "@/lib/local/covers";
import { normalizeText } from "@/lib/local/libraryIndex";
import { canReadSongFiles, readSongLyrics } from "@/lib/local/songFile";
import type { LocalTrack } from "@/lib/local/types";
import { readLocalLyrics } from "@/lib/lyrics/localLyrics";
import type { LyricsResult } from "@/lib/lyrics/lrclib";
import { findSong, readChosen, type SongLyricsMap } from "@/lib/lyrics/songLyrics";
import { isDemoMode } from "@/lib/runtime";

export interface QuizRound {
  track: LocalTrack;
  choices: Answer[];
  /** The key of the right choice, for games where that isn't simply the song. */
  right?: string;
  /** For "lyrics": four lines, shown one after another. For "finish": the lines before the one that's asked for. */
  lines?: string[];
  /** For "cover". */
  cover?: string;
  /** For "sound": how far into the song the snippet begins, from 0 to 1. */
  at?: number;
  /** It was wrong in an earlier game. */
  again?: boolean;
}

/** What would be right. */
export const rightAnswer = (round: QuizRound, mode: QuizMode): Answer => round.choices.find((c) => c.key === round.right) ?? answerFor(round.track, mode);

export interface QuizSources {
  tracks: LocalTrack[];
  plays: (t: LocalTrack) => number;
  /** Lyrics people picked or wrote themselves. */
  songLyrics: SongLyricsMap;
  /** Lyrics from LRCLIB that were shown before, by `lyricsKey`. Nothing new is asked for. */
  seenLyrics: Map<string, LyricsResult>;
  /** Words that are kept for search, which knows more songs than were shown lately. */
  knownWords: (t: LocalTrack) => readonly string[] | null;
  /** For "since": when a song was played first, and when the history begins. */
  first?: { at: (t: LocalTrack) => number | undefined; since: number; now: number };
  /** Songs that were wrong a while ago, by `askedKey`. A few of them come back. */
  again?: ReadonlySet<string>;
  /** The song that's on now, which would be too easy. */
  playing: { title: string; artist: string } | null;
}

export const lyricsKey = (title: string, artist: string) => normalizeText(`${title}|${artist.split(/,\s*|;\s*/)[0]}`);

const AT_ONCE = 6;
/** Most songs have no lyrics in many libraries, so it stops looking at some point. */
const MAX_READ = 400;
const MAX_WAIT_MS = 12_000;
/** So a game is still mostly new. */
const MOST_AGAIN = 3;

async function lyricsOf(track: LocalTrack, { songLyrics, seenLyrics, knownWords }: QuizSources): Promise<string | null> {
  const words = (l: LyricsResult | null | undefined) =>
    !l || l.instrumental ? null : l.syncedLines.length > 0 ? l.syncedLines.map((line) => line.text).join("\n") : l.plainLyrics;
  const chosen = findSong(songLyrics, track)?.lyrics;
  if (chosen) return words(readChosen(chosen));
  if (isDemoMode()) return words(getDemoLibraryLyrics(track.title, track.artist));
  const seen = words(seenLyrics.get(lyricsKey(track.title, track.artist))) ?? knownWords(track)?.join("\n") ?? null;
  if (seen || !canReadSongFiles()) return seen;
  return words(readLocalLyrics(await readSongLyrics(track.path)));
}

/** The rounds of the games where one of four songs is ahead. */
function groupRounds(mode: "first" | "plays", candidates: LocalTrack[], plays: QuizSources["plays"], random: () => number, most = ROUNDS): QuizRound[] {
  const known = candidates.filter((t) => (mode === "plays" ? plays(t) > 0 : (t.year ?? 0) > 0));
  const groups: QuizRound[] = [];
  const used = new Set<string>();
  while (groups.length < most) {
    // Songs come back only when there aren't enough for ten rounds
    const group = pickGroup(mode, known, plays, used, random) ?? pickGroup(mode, known, plays, new Set(groups.map((g) => g.track.path)), random);
    if (!group) break;
    for (const { track } of group.choices) used.add(track.path);
    groups.push({ ...group, right: answerFor(group.track, mode).key });
  }
  return groups;
}

/** Whether enough was played for "Which did you play more?". Songs with about as many plays as another don't make a question. */
export const canAskPlays = (tracks: LocalTrack[], plays: QuizSources["plays"]) =>
  groupRounds("plays", pickCandidates(tracks.filter((t) => plays(t) > 0), "plays", plays, seeded(1)), plays, seeded(1), MIN_ROUNDS).length >= MIN_ROUNDS;

/** Finds the songs for a game, with up to a few spare ones. `onFound` says how many there are so far. */
export async function prepareRounds(
  mode: QuizMode, sources: QuizSources, random: () => number, onFound: (count: number) => void, cancelled: () => boolean
): Promise<QuizRound[]> {
  const rounds = await findRounds(mode, sources, random, onFound, cancelled);
  const { again } = sources;
  if (!again?.size || mode === "first" || mode === "plays") return rounds;
  // They were looked for first, so they'd all be at the start
  const marked = rounds.map((r) => (again.has(askedKey(r.track, mode)) ? { ...r, again: true } : r));
  return [...shuffled(marked.slice(0, ROUNDS), random), ...marked.slice(ROUNDS)];
}

async function findRounds(
  mode: QuizMode, sources: QuizSources, random: () => number, onFound: (count: number) => void, cancelled: () => boolean
): Promise<QuizRound[]> {
  const { tracks, plays, playing } = sources;
  const playingKey = playing && lyricsKey(playing.title, playing.artist);
  let candidates = pickCandidates(tracks, mode, plays, random).filter((t) => lyricsKey(t.title, t.artist) !== playingKey);
  if (sources.again?.size) {
    const due = candidates.filter((t) => sources.again!.has(askedKey(t, mode)));
    candidates = [...due.slice(0, MOST_AGAIN), ...candidates.filter((t) => !due.includes(t))];
  }
  const pool = tracks.filter((t) => canAsk(t, mode));
  const round = (track: LocalTrack, extra: Partial<QuizRound>): QuizRound => ({ track, choices: makeChoices(track, mode, pool, random), ...extra });
  const usable = (rounds: QuizRound[]) => rounds.filter((r) => r.choices.length > 1);

  // Not the very start, which is often quiet or gives the song away
  if (mode === "sound") return usable(candidates.slice(0, ROUNDS * 2).map((t) => round(t, { at: 0.2 + random() * 0.35 })));

  if (mode === "first" || mode === "plays") {
    return groupRounds(mode, candidates, plays, random);
  }

  if (mode === "since") {
    const { first } = sources;
    if (!first) return [];
    return candidates.flatMap((track): QuizRound[] => {
      const at = first.at(track);
      const months = plays(track) > 1 && knowsFirst(at, first.since, first.now) ? pickMonths(track, at, first.since, first.now, random) : null;
      return months ? [{ track, ...months }] : [];
    }).slice(0, ROUNDS);
  }

  const needsWords = mode === "lyrics" || mode === "finish";
  if (needsWords) {
    // Ones that surely have lyrics don't need their file read
    const sure = (t: LocalTrack) => Boolean(findSong(sources.songLyrics, t)?.lyrics) || sources.seenLyrics.has(lyricsKey(t.title, t.artist)) || sources.knownWords(t) !== null;
    const first = (t: LocalTrack) => sure(t) || Boolean(sources.again?.has(askedKey(t, mode)));
    candidates = [...candidates.filter(first), ...candidates.filter((t) => !first(t))];
  }

  const rounds: QuizRound[] = [];
  /** For "finish": other lines of each round's song. */
  const wrongLines: string[][] = [];
  /** Words or pictures that were asked about already. */
  const asked = new Set<string>();
  const until = Date.now() + MAX_WAIT_MS;
  let next = 0;
  const work = async () => {
    while (rounds.length < ROUNDS && next < Math.min(candidates.length, MAX_READ) && Date.now() < until && !cancelled()) {
      const track = candidates[next++];
      const clue = await (needsWords ? lyricsOf(track, sources) : loadLocalCover(track)).catch(() => null);
      if (!clue || asked.has(clue) || rounds.length >= ROUNDS || cancelled()) continue;
      if (mode === "finish") {
        const found = pickFinish(clue, random);
        if (!found) continue;
        asked.add(clue);
        rounds.push({ track, choices: [], right: found.next, lines: found.lines });
        wrongLines.push(found.wrong);
        onFound(rounds.length);
        continue;
      }
      const lines = mode === "lyrics" ? pickLines(clue, track.title, random) : undefined;
      if (lines === null) continue;
      asked.add(clue);
      rounds.push(round(track, lines ? { lines } : { cover: clue }));
      onFound(rounds.length);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  if (mode === "finish") {
    return rounds.map((r, i) => {
      const others = rounds.flatMap((o) => (o === r ? [] : [o.right!, ...o.lines!]));
      const lines = [r.right!, ...fillWrong(r.right!, wrongLines[i], others, random)];
      return { ...r, choices: shuffled(lines, random).map((line): Answer => ({ key: line, label: line, detail: "", track: r.track })) };
    }).filter((r) => r.choices.length > 2);
  }
  return usable(rounds);
}
