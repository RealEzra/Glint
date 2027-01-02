/** Karaoke night with this computer's songs. Only the main window has those and plays them, so it runs the night for every screen. */
import { type ChosenSong, type KaraokeAction, KaraokeNight, type KaraokeTools, type KaraokeView } from "@/lib/karaoke/night";
import { useEffectPrefs } from "@/lib/effects/prefs";
import type { LocalTrack } from "@/lib/local/types";
import { hasTimedWords } from "@/lib/lyrics/timedWords";
import { justEnded } from "@/lib/party/eggs";
import { useEffectsStore } from "@/store/effectsStore";
import { usePlayerStore } from "@/store/playerStore";

export type KaraokeAnswer = KaraokeView | { on: false };

/** The phone that asks waits for 8 seconds at most. */
const WORDS_WITHIN_MS = 5000;

let night: KaraokeNight | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
/** What was on before the first song, to bring back at the end. */
let before: { pitch: number; lessVocals: number; repeat: ReturnType<typeof usePlayerStore.getState>["repeat"]; upNext: LocalTrack[] } | null = null;
/** The song that was put on last. */
let on: LocalTrack | null = null;
let stopWatching = () => {};

const listening = () => {
  const { track, isPlaying, progressMs, queue } = usePlayerStore.getState();
  return { song: track?.id ?? null, isPlaying, positionMs: progressMs, durationMs: track?.durationMs ?? 0, upcoming: queue.length, sleeps: false };
};
const isOn = () => on !== null && usePlayerStore.getState().localPlaying()?.path === on.path;

function keepBefore() {
  if (before) return;
  const { pitch, lessVocals } = useEffectsStore.getState().effects;
  const { repeat, localUpNext } = usePlayerStore.getState();
  before = { pitch, lessVocals, repeat, upNext: localUpNext() };
}

/** Tells the night when the song is over, also when someone put on another one. */
function watch() {
  stopWatching();
  let last = listening();
  let heard = false;
  stopWatching = usePlayerStore.subscribe(() => {
    const now = listening();
    const plays = isOn();
    if (heard && (!plays || justEnded(last, now))) {
      stopWatching();
      night?.songEnded();
    }
    heard ||= plays && now.isPlaying;
    last = now;
  });
}

const tools: KaraokeTools = {
  hasWords: (track) => hasTimedWords(track, WORDS_WITHIN_MS),
  play: (track) => {
    on = track;
    // The queue from before comes back by itself, so there's nothing to undo
    void usePlayerStore.getState().playLocalTracks([track], { undo: false }).then(() => usePlayerStore.getState().setLocalRepeat("off"));
    watch();
  },
  pause: () => {
    stopWatching();
    const { isPlaying, togglePlay } = usePlayerStore.getState();
    if (isPlaying && isOn()) void togglePlay();
  },
  sound: ({ key, quiet }) => {
    keepBefore();
    useEffectsStore.getState().setEffects({ pitch: key, lessVocals: quiet ? useEffectPrefs.getState().karaoke : 0 });
  },
  restore: () => {
    stopWatching();
    if (!before) return;
    const { pitch, lessVocals, repeat, upNext } = before;
    useEffectsStore.getState().setEffects({ pitch, lessVocals });
    // Whoever put on something else meanwhile wants to hear that
    if (isOn()) {
      const player = usePlayerStore.getState();
      player.setLocalRepeat(repeat);
      if (upNext.length > 0) void player.queueLocalTracks(upNext, "end");
    }
    before = null;
    on = null;
  },
  hears: () => isOn() && usePlayerStore.getState().progressMs > 0,
  now: () => Date.now(),
};

function forgetIfOver() {
  if (!night?.over) return;
  clearInterval(timer);
  night = null;
}

/** What the server passes on from a TV or a phone. It says who asked, so nobody can sing or clap for someone else. */
export async function answerKaraoke({ player, screen, action }: { player: string | null; screen: boolean; action: KaraokeAction | null }, choose: (song: string) => ChosenSong): Promise<KaraokeAnswer> {
  if (action?.type === "open" && !night) {
    night = new KaraokeNight(tools);
    timer = setInterval(() => {
      night?.tick();
      forgetIfOver();
    }, 1000);
  } else if (night && action) await night.act(player, screen, action, choose);
  const view = night?.look(player, screen);
  forgetIfOver();
  return night && view ? view : { on: false };
}
