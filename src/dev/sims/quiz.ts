import { useDevScreen } from "@/components/dev/devScreen";
import { isMadeUp } from "@/dev/scenarios";
import { mayChangeData } from "@/dev/sims/allowed";
import { openStudio, Stopped, until } from "@/dev/sims/show";
import type { Sim } from "@/dev/sims/types";
import { beginSimulation, simulations } from "@/lib/dev/simulating";
import { everyTrack } from "@/lib/local/hiddenCopies";
import { everyoneAnswers, friendsPlay, oneMoreJoins } from "@/lib/quiz/madeUpPlayers";
import { openLibrary } from "@/hooks/useSharedLibrary";
import { friendsSing } from "@/lib/karaoke/madeUpSingers";
import { answerKaraoke } from "@/lib/karaoke/nightGame";
import { loadWords } from "@/lib/lyrics/wordStore";
import { PARTY_GAMES, type PartyGame } from "@/lib/quiz/party";
import { answerQuiz } from "@/lib/quiz/partyGame";
import { fillTape, newTape, SIDE_NAMES } from "@/lib/tape/mixtape";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";
import { useTapeStore } from "@/store/tapeStore";

const PLAY_MS = 500;

/** The game runs for real, with songs from the library. Only the phones are made up. */
async function play(game: PartyGame) {
  let timer = 0;
  let over = false;
  beginSimulation({
    id: "quiz", name: "Guess the song", music: true,
    stop: () => {
      over = true;
      window.clearInterval(timer);
      void answerQuiz({ player: null, screen: false, action: { type: "close" } });
      useDevScreen.setState({ surface: null, tvPage: null });
    },
  });
  // The TV opens a game by itself, and then it can become another one
  useDevScreen.setState({ surface: "tv", tvPage: "quiz" });
  await new Promise((done) => setTimeout(done, 1500));
  // Or the game would go on where nobody sees it
  if (over) throw new Stopped();
  const openedAt = Date.now();
  await answerQuiz({ player: null, screen: true, action: { type: "open", game } });
  if (over) throw new Stopped();
  let busy = false;
  let started = false;
  timer = window.setInterval(async () => {
    if (busy) return;
    busy = true;
    // The demo's own TV page has the two friends play already
    await answerQuiz({ player: null, screen: true, action: null }).then(async (view) => {
      await friendsPlay(view, openedAt);
      // Long enough to see both of them join
      if (started || !view.on || view.phase !== "lobby" || view.players.length < 2 || Date.now() - openedAt < 5500) return;
      started = true;
      await answerQuiz({ player: null, screen: true, action: { type: "start" } });
    }).catch((problem) => console.warn("The made-up players had a problem:", problem));
    busy = false;
  }, PLAY_MS);
}

const look = () => answerQuiz({ player: null, screen: false, action: null });

/** Starts a game when none is on, and waits until it's that far. */
async function inGame(wanted: readonly string[]) {
  // This game needs neither covers nor files, so made-up songs are enough
  if (!(await look()).on) await play("first");
  let problem = "";
  const ready = await until(async () => {
    const view = await look();
    if (!view.on) {
      if (simulations().some((s) => s.id === "quiz")) return false;
      throw new Stopped();
    }
    problem = view.problem;
    return problem || wanted.includes(view.phase);
  }, 20_000);
  if (problem || !ready) throw new Error(problem || "The game didn't get that far.");
}

/** For real too: it plays songs from the library, and only the two singers are made up. */
async function karaokeNight() {
  let timer = 0;
  const ask = (action: Parameters<typeof answerKaraoke>[0]["action"]) => answerKaraoke({ player: null, screen: true, action }, () => { throw new Error("Nobody chooses a song here."); });
  beginSimulation({
    id: "karaoke", name: "Karaoke night", music: true,
    stop: () => {
      window.clearInterval(timer);
      void ask({ type: "close" });
      useDevScreen.setState({ surface: null, tvPage: null });
    },
  });
  await loadWords();
  const library = openLibrary();
  const songs = () => library.playable().tracks.map((track) => ({ track, cover: null }));
  useDevScreen.setState({ surface: "tv", tvPage: "karaoke" });
  const openedAt = Date.now();
  let started = false;
  timer = window.setInterval(async () => {
    const view = await ask(null);
    await friendsSing(view, openedAt, songs);
    // Long enough to see both of them choose
    if (started || !view.on || view.phase !== "lobby" || view.list.length < 2 || Date.now() - openedAt < 5500) return;
    started = true;
    await ask({ type: "next" });
  }, PLAY_MS);
}

const TAPE = "dev-tape";

async function playTape(): Promise<void> {
  if (!mayChangeData()) throw new Error("Play a mixtape first. Making one up needs test data, because it replaces Up next.");
  if (useLibraryStore.getState().tracks.length === 0) await useLibraryStore.getState().init();
  const { sides } = fillTape(everyTrack(useLibraryStore.getState()).filter((t) => t.durationMs > 20_000 && !isMadeUp(t)).slice(0, 30), 60);
  if (sides[0].length === 0) throw new Error("There are no songs in the library that could be played from a mixtape. Made-up ones have no files.");
  // With few songs, all of them fit on one side, and there would be nothing to turn over to
  if (sides[1].length === 0) sides[1] = sides[0].splice(Math.ceil(sides[0].length / 2));
  // Not saved. Only changing it would do that.
  const tape = { ...newTape(Date.now(), TAPE), label: "Made-up mixtape", sides };
  useTapeStore.setState((s) => ({ tapes: [tape, ...s.tapes.filter((t) => t.id !== TAPE)] }));
  let close = () => {};
  beginSimulation({
    id: "tape", name: "Mixtape", music: true,
    stop: () => {
      useTapeStore.getState().remove(TAPE);
      close();
    },
  });
  close = openStudio("tape");
  await useTapeStore.getState().play(TAPE, 0);
}

/** Goes to the last seconds of what plays from a tape. */
async function toTheEnd() {
  if (!useTapeStore.getState().deck) await playTape();
  const { deck, tapes } = useTapeStore.getState();
  const side = tapes.find((t) => t.id === deck?.id)?.sides[deck!.side] ?? [];
  const player = usePlayerStore.getState();
  const upNext = player.localUpNext();
  const last = side[side.length - 1];
  const index = upNext.findIndex((t) => t.title === last?.title && t.artist === last?.artist);
  if (!deck || index < 0) throw new Error("The tape's last song isn't in Up next any more.");
  // The first one is what plays, and the queue begins after it
  if (index > 0) player.playQueueItem(index - 1);
  // It has to be open before it can be moved
  await new Promise((done) => setTimeout(done, 1200));
  const { track, seek } = usePlayerStore.getState();
  if (track) seek(Math.max(0, track.durationMs - 5000));
}

const group = "Quiz and mixtapes" as const;
export const QUIZ_SIMS: Sim[] = [
  { id: "quiz-play", group, name: "Guess the song with two players", about: "On the TV layout. They join, and then it starts by itself.", choices: PARTY_GAMES.map(({ id, label }) => ({ id, name: label })), run: (game) => play(game as PartyGame) },
  { id: "quiz-join", group, name: "One more joins", run: async () => { await inGame(["lobby", "question", "answer", "end"]); if (!(await oneMoreJoins())) throw new Error("The game is full."); } },
  {
    id: "quiz-answer", group, name: "Everyone answers now", choices: [{ id: "right", name: "Right" }, { id: "wrong", name: "Wrong" }],
    run: async (how) => { await inGame(["question"]); if (!(await everyoneAnswers(how === "right"))) throw new Error("No question is being asked right now."); },
  },
  { id: "karaoke-night", group, name: "Karaoke night with two singers", about: "On the TV layout. Needs songs in the library whose words were shown before.", run: karaokeNight },
  { id: "tape-end", group, name: `Side ${SIDE_NAMES[0]} ends in 5 seconds`, about: "Of the mixtape that plays, or a made-up one.", run: toTheEnd },
];
