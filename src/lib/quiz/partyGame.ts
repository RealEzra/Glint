/** The game with this computer's songs. Only the main window has those, so it runs the game for every screen. */
import { prepareRounds, type QuizRound } from "@/lib/foryou/quizRounds";
import { SnippetPlayer } from "@/lib/foryou/snippetPlayer";
import { loadLocalCover } from "@/lib/local/covers";
import { TrackFinder } from "@/lib/local/playlists";
import { countPlays } from "@/lib/local/smartPlaylists";
import type { LocalTrack } from "@/lib/local/types";
import { linesOf, loadWords } from "@/lib/lyrics/wordStore";
import { PartyQuiz, type PartyTools, QUESTION_MS, type QuizAction, type QuizView, REVEAL_MS } from "@/lib/quiz/party";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";
import { useServerStore } from "@/store/serverStore";
import { useSongLyricsStore } from "@/store/songLyricsStore";

export type QuizAnswer = QuizView | { on: false };

let party: PartyQuiz | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
let sound: { snippets: SnippetPlayer; round: QuizRound; stopWatching: () => void } | null = null;
/** The game stopped the music, so it goes on afterwards. */
let paused = false;

function openSound(round: QuizRound) {
  const snippets = new SnippetPlayer((state) => {
    if (state === "failed" && sound?.snippets === snippets) party?.songFailed(sound.round);
  });
  // Two songs at once would be a mess
  const stopWatching = usePlayerStore.subscribe((s, before) => s.isPlaying && !before.isPlaying && snippets.stop());
  return { snippets, round, stopWatching };
}

const tools: PartyTools = {
  prepare: async (game) => {
    await loadWords();
    const { tracks } = useLibraryStore.getState();
    const counts = countPlays(useExtrasStore.getState().listeningHistory, new TrackFinder(tracks, useServerStore.getState().server?.key ?? null));
    const plays = (t: LocalTrack) => counts.get(t.path)?.plays ?? 0;
    const asked = party;
    const sources = { tracks, plays, songLyrics: useSongLyricsStore.getState().songs, seenLyrics: new Map(), knownWords: linesOf, playing: usePlayerStore.getState().track };
    return prepareRounds(game, sources, Math.random, () => {}, () => party !== asked);
  },
  hear: (round) => {
    if (!round) {
      sound?.stopWatching();
      sound?.snippets.close();
      sound = null;
      return;
    }
    sound ??= openSound(round);
    sound.round = round;
    sound.snippets.open(round.track, round.at ?? 0);
    sound.snippets.play((QUESTION_MS + REVEAL_MS) / 1000);
  },
  quiet: (on) => {
    const { isPlaying, togglePlay } = usePlayerStore.getState();
    if (on ? isPlaying : paused && !isPlaying) void togglePlay();
    paused = on && isPlaying;
  },
  now: () => Date.now(),
  id: () => crypto.randomUUID().slice(0, 8),
};

function forgetIfOver() {
  if (!party?.over) return;
  clearInterval(timer);
  party = null;
}

/** What the server passes on from a TV or a phone. It says who asked, so nobody can answer for someone else. */
export async function answerQuiz({ player, screen, action }: { player: string | null; screen: boolean; action: QuizAction | null }): Promise<QuizAnswer> {
  if (action?.type === "open" && !party) {
    party = new PartyQuiz(action.game, tools);
    // Ends the game when its TV is gone
    timer = setInterval(() => {
      party?.tick();
      forgetIfOver();
    }, 1000);
  } else if (party && action) {
    // Finding songs can take a while, and the screens show that meanwhile
    const done = party.act(player, action);
    if (action.type === "start") await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 50))]);
    else await done;
  }
  const view = party?.look(player, screen);
  forgetIfOver();
  return party && view ? view : { on: false };
}

/** The right answer, for the made-up players in the demo. */
export const quizHint = () => party?.hint() ?? null;

/** The picture of this round, as far as it may be seen. */
export async function quizCover(number: number): Promise<{ cover: string | null }> {
  const round = party?.coverRound(number);
  return { cover: (round && (round.cover ?? (await loadLocalCover(round.track)))) || null };
}
