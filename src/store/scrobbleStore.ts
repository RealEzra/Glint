import { create } from "zustand";
import { isAndroidRuntime, isMainWindow } from "@/lib/runtime";
import { countsAsListen, findAccount, type Listen, sendListens, sendPlayingNow, toListen } from "@/lib/scrobble/listenBrainz";
import { ListenQueue, type QueueProblem } from "@/lib/scrobble/listenQueue";
import type { CompanionTrack } from "@/store/playerStore";

interface Account {
  token: string;
  name: string;
  /** Off keeps the account, but stops new plays. */
  on: boolean;
}

/** Kept apart from the settings, so the token never ends up in a backup. */
const ACCOUNT_KEY = "glint_listenbrainz_account";
const WAITING_KEY = "glint_listenbrainz_waiting";

/** Skipping through songs shouldn't announce each one. */
const PLAYING_NOW_AFTER_MS = 5000;

/** Only the apps send plays. A phone's browser would send the computer's plays a second time. */
export const canScrobble = () => isMainWindow() || isAndroidRuntime();

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is full, so it only lasts until Glint closes
  }
}

interface ScrobbleStore {
  account: Account | null;
  waiting: number;
  problem: QueueProblem;
  /** Throws an error that can be shown as it is. */
  connect: (token: string) => Promise<void>;
  disconnect: () => void;
  setOn: (on: boolean) => void;
}

let queue: ListenQueue | null = null;

export const useScrobbleStore = create<ScrobbleStore>((set, get) => {
  const setAccount = (account: Account | null) => {
    write(ACCOUNT_KEY, account);
    set({ account });
  };

  return {
    account: canScrobble() ? read<Account>(ACCOUNT_KEY) : null,
    waiting: 0,
    problem: null,

    connect: async (typed) => {
      const token = typed.trim();
      // Anything else can't be put in a request
      if (!/^[\x21-\x7e]+$/.test(token)) throw new Error("That isn't a ListenBrainz token.");
      let name: string | null;
      try {
        name = await findAccount(token);
      } catch (err) {
        console.warn("ListenBrainz:", err);
        throw new Error("Glint couldn't reach ListenBrainz. Try again in a moment.");
      }
      if (!name) throw new Error("ListenBrainz doesn't know this token. Copy it again from your ListenBrainz settings.");
      const before = get().account;
      if (before && before.name !== name) write(WAITING_KEY, null);
      setAccount({ token, name, on: true });
      startQueue();
    },

    disconnect: () => {
      queue?.stop();
      queue = null;
      write(WAITING_KEY, null);
      setAccount(null);
      set({ waiting: 0, problem: null });
    },

    setOn: (on) => {
      const { account } = get();
      if (account) setAccount({ ...account, on });
    },
  };
});

function startQueue() {
  queue?.stop();
  const { account } = useScrobbleStore.getState();
  if (!account) return;
  const saved = read<Listen[]>(WAITING_KEY);
  queue = new ListenQueue({
    waiting: Array.isArray(saved) ? saved : [],
    save: (waiting) => write(WAITING_KEY, waiting.length > 0 ? waiting : null),
    send: (listens) => sendListens(account.token, listens),
    changed: (waiting, problem) => useScrobbleStore.setState({ waiting, problem }),
    later: (run, ms) => {
      const timer = window.setTimeout(run, ms);
      return () => window.clearTimeout(timer);
    },
  });
  void queue.flush();
}

/** Sends what's left from last time, and again whenever the connection returns. */
export function startScrobbling(): () => void {
  if (!canScrobble()) return () => {};
  startQueue();
  const flush = () => void queue?.flush();
  window.addEventListener("online", flush);
  return () => {
    window.removeEventListener("online", flush);
    queue?.stop();
    queue = null;
  };
}

let lastSentPlay = 0;

/** Called again and again while a song plays. Sends each play once, when it has been heard for long enough. */
export function scrobblePlay(song: CompanionTrack, startedAt: number, listenedMs: number) {
  if (!useScrobbleStore.getState().account?.on || startedAt === lastSentPlay) return;
  if (!countsAsListen(listenedMs, song.durationMs)) return;
  lastSentPlay = startedAt;
  const listen = toListen(song, startedAt);
  if (listen) queue?.add(listen);
}

let nowPlaying: CompanionTrack | null = null;
let nowTimer: number | undefined;

export function scrobbleNowPlaying(song: CompanionTrack | null, isPlaying: boolean) {
  if (!song || !isPlaying || !useScrobbleStore.getState().account?.on) return;
  const same = nowPlaying?.id === song.id;
  nowPlaying = song;
  if (same) return;
  window.clearTimeout(nowTimer);
  nowTimer = window.setTimeout(() => {
    const { account, problem } = useScrobbleStore.getState();
    const listen = nowPlaying && toListen(nowPlaying, 0);
    if (account?.on && problem !== "denied" && listen) void sendPlayingNow(account.token, listen);
  }, PLAYING_NOW_AFTER_MS);
}
