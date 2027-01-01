/** A song that doesn't exist, played by an app that isn't there. */
import { DEMO_TRACKS } from "@/lib/demo/demoData";
import { beginSimulation, endSimulation, simulations } from "@/lib/dev/simulating";
import { type NativeMediaState, usePlayerStore } from "@/store/playerStore";

const ID = "song";
export interface MadeUpSong {
  title: string;
  artist: string;
  album: string;
  cover: string | null;
  durationMs: number;
}

export const MADE_UP: readonly MadeUpSong[] = DEMO_TRACKS.map((t) => ({ title: t.title, artist: t.artist, album: t.album, cover: t.coverUrl, durationMs: t.durationMs }));

let source = "Spotify";
let at = 0;
/** What happens when it's over: the next one, or nothing, like after the last song of an album. */
let stops = false;

const playing = () => simulations().some((s) => s.id === ID);

const state = (song: MadeUpSong, part: Partial<NativeMediaState> = {}): NativeMediaState => ({
  active: true, sourceApp: source, title: song.title, artist: song.artist, album: song.album, coverDataUrl: song.cover,
  isPlaying: true, positionMs: 0, durationMs: song.durationMs, ...part,
});

const handlers = {
  skip: (by: number) => {
    at = (at + by + MADE_UP.length) % MADE_UP.length;
    stops = false;
    usePlayerStore.getState().pretendSong(state(MADE_UP[at]), handlers);
  },
  ended: () => endSimulation(ID),
};

/** Looks for the end, because no app is there to say so. */
function follow(): () => void {
  const timer = window.setInterval(() => {
    const { track, isPlaying, progressMs, progressUpdatedAt } = usePlayerStore.getState();
    if (!track || !isPlaying || track.durationMs <= 0) return;
    const now = progressMs + Date.now() - progressUpdatedAt;
    if (now < track.durationMs) return;
    if (!stops) return handlers.skip(1);
    usePlayerStore.setState({ isPlaying: false, progressMs: track.durationMs, progressUpdatedAt: Date.now() });
  }, 250);
  return () => window.clearInterval(timer);
}

export function playMadeUp(part: Partial<MadeUpSong> & { from?: string; positionMs?: number; stops?: boolean } = {}) {
  if (part.from) source = part.from;
  stops = part.stops ?? false;
  const song = { ...MADE_UP[at], ...part };
  if (!playing()) {
    const unfollow = follow();
    beginSimulation({
      id: ID, name: "A made-up song", music: true,
      stop: () => {
        unfollow();
        usePlayerStore.getState().pretendSong(null);
      },
    });
  }
  usePlayerStore.getState().pretendSong(state(song, { positionMs: part.positionMs ?? 0 }), handlers);
}

/** For what needs a song that plays. A real one is fine. */
export function ensureSong() {
  const { track, isPlaying } = usePlayerStore.getState();
  if (!track || !isPlaying) playMadeUp();
}
