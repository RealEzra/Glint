import { invoke } from "@/lib/native";
import { create } from "zustand";
import type { CompanionTrack } from "@/store/playerStore";
import { hasDesktopPages } from "@/lib/runtime";
import { countsAsListen } from "@/lib/scrobble/listenBrainz";
import { reportPlay, resumeCovers, toServerError } from "@/lib/server/request";
import { readServerPath } from "@/lib/server/serverSong";

export interface ServerInfo {
  /** Part of its songs' paths. */
  key: string;
  /** Such as "Navidrome". */
  name: string;
  address: string;
  username: string;
  /** The server has synced lyrics. */
  lyrics: boolean;
}

export interface ServerSignIn {
  address: string;
  username: string;
  /** The password or API key. The native app gets it once, and the page never gets it back. */
  secret: string;
  apiKey: boolean;
}

/** On this device only, like the sign-in, which the native app keeps. A backup must not make another computer report plays. */
const REPORT_KEY = "glint_music_server_report";

/** Only the desktop app's main window plays music from a server, and the web demo pretends to. */
export const canUseServer = () => hasDesktopPages();

interface ServerStore {
  server: ServerInfo | null;
  /** A friend's server, for as long as the Jam goes on. */
  guest: ServerInfo | null;
  /** The saved server was looked up, whether there's one or not. */
  loaded: boolean;
  /** Tells the server which of its songs were played. */
  reportPlays: boolean;
  init: () => Promise<void>;
  /** These two throw a ServerError that can be shown. */
  test: (typed: ServerSignIn) => Promise<ServerInfo>;
  connect: (typed: ServerSignIn) => Promise<ServerInfo>;
  /** Asks the connected server for a sign of life. */
  check: () => Promise<void>;
  disconnect: () => Promise<void>;
  setReportPlays: (on: boolean) => void;
  /** Throws a ServerError that can be shown. */
  connectGuest: (typed: Omit<ServerSignIn, "apiKey">) => Promise<void>;
  /** The guest server that the app still has after the page was reloaded. */
  findGuest: () => Promise<void>;
  disconnectGuest: () => void;
}

export const useServerStore = create<ServerStore>((set, get) => {
  let loading: Promise<void> | null = null;

  const setReportPlays = (reportPlays: boolean) => {
    set({ reportPlays });
    try {
      if (reportPlays) localStorage.setItem(REPORT_KEY, "1");
      else localStorage.removeItem(REPORT_KEY);
    } catch {
      // Storage is full, so it only lasts until Glint closes
    }
  };
  const run = async <T>(command: string, args?: Record<string, unknown>) => {
    try {
      return await invoke<T>(command, args);
    } catch (err) {
      throw toServerError(err);
    }
  };

  return {
    server: null,
    guest: null,
    loaded: false,
    // Tests load this without a browser
    reportPlays: globalThis.localStorage?.getItem(REPORT_KEY) === "1",

    init: () =>
      (loading ??= (async () => {
        const server = canUseServer() ? await run<ServerInfo | null>("get_music_server").catch(() => null) : null;
        set({ server, loaded: true });
      })()),

    test: (typed) => run<ServerInfo>("test_music_server", { typed }),

    connect: async (typed) => {
      const before = get().server;
      const server = await run<ServerInfo>("connect_music_server", { typed });
      resumeCovers();
      // Nobody agreed to this for another server
      if (before?.key !== server.key) setReportPlays(false);
      set({ server });
      return server;
    },

    check: async () => {
      const { server } = get();
      if (server) await run("ask_music_server", { server: server.key, method: "ping", params: {} });
      resumeCovers();
    },

    disconnect: async () => {
      await run("disconnect_music_server");
      setReportPlays(false);
      set({ server: null });
    },

    setReportPlays,

    connectGuest: async (typed) => {
      const guest = await run<ServerInfo>("connect_jam_server", { typed: { ...typed, apiKey: false } });
      resumeCovers();
      set({ guest });
    },
    findGuest: async () => {
      const guest = canUseServer() ? await run<ServerInfo | null>("get_jam_server").catch(() => null) : null;
      if (guest) set({ guest });
    },
    disconnectGuest: () => {
      if (get().guest) set({ guest: null });
      if (canUseServer()) run("disconnect_jam_server").catch(() => {});
    },
  };
});

let lastReported = 0;

/** Called again and again while a song plays. Reports each play once, when it has been heard for long enough. */
export function reportServerPlay(song: CompanionTrack, startedAt: number, listenedMs: number) {
  const id = readServerPath(song.queueUid);
  const { reportPlays, server } = useServerStore.getState();
  if (!id || !reportPlays || id.server !== server?.key || startedAt === lastReported) return;
  if (!countsAsListen(listenedMs, song.durationMs)) return;
  lastReported = startedAt;
  reportPlay(id, startedAt).catch((err) => console.warn("The music server didn't get this play:", toServerError(err).message));
}
