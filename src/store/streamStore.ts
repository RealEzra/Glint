import { invoke } from "@/lib/native";
import { create } from "zustand";
import type { LocalTrack } from "@/lib/local/types";
import { keep } from "@/lib/keep";
import { demoSessions } from "@/lib/demo/demoHistory";
import { hasDesktopPages, isDemoMode } from "@/lib/runtime";
import { followQueue, placeInQueue, readRules, type RequestRules, shownRequests, type SongRequest } from "@/lib/stream/requests";
import { endSession, readSessions, startSession, type StreamSession } from "@/lib/stream/session";
import { isJamOn, useJamStore } from "@/store/jamStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";

/** Kept apart from the settings. They're about one computer's streams, so they aren't in backups. */
const RULES_KEY = "glint_song_requests";
const SESSIONS_KEY = "glint_stream_sessions";

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

const write = (key: string, value: unknown) => keep(key, JSON.stringify(value));

interface StreamStore {
  rules: RequestRules;
  /** Songs that play or wait, in that order, and then the ones to accept. Gone when Glint closes, like Up next. */
  requests: SongRequest[];
  /** Newest first. */
  sessions: StreamSession[];
  setRules: (patch: Partial<RequestRules>) => void;
  /** Adds a checked request to Up next, or asks the streamer first. */
  add: (user: string, track: LocalTrack) => Promise<SongRequest>;
  /** False when Glint isn't playing from the library, so there's no Up next. */
  accept: (id: string) => Promise<boolean>;
  remove: (id: string) => void;
  startStream: () => void;
  endStream: () => void;
  /** Returns a way to undo it. */
  forgetStream: (startedAt: number) => () => void;
}

/** Puts a song in Up next and returns its entry there. */
async function queueRequest(track: LocalTrack, requests: SongRequest[]): Promise<LocalTrack | null> {
  const player = usePlayerStore.getState();
  // Without this, the song would start by itself and stop another app
  if (!player.localActive) return null;
  // Everything added goes to the Jam's queue then, where a request can't be found again
  if (isJamOn(useJamStore.getState())) return null;
  const at = placeInQueue(requests, player.localUpNext().slice(1));
  await player.queueLocalTracks([track], "next");
  const queued = player.localUpNext()[1] ?? null;
  if (queued && at > 0) player.moveInQueue(0, at);
  return queued;
}

export const useStreamStore = create<StreamStore>((set, get) => {
  const saveSessions = (sessions: StreamSession[]) => {
    write(SESSIONS_KEY, sessions);
    set({ sessions });
  };
  const follow = () => set((s) => ({ requests: followQueue(s.requests, usePlayerStore.getState().localUpNext()) }));

  return {
    rules: readRules(hasDesktopPages() ? read(RULES_KEY) ?? (isDemoMode() ? { on: true } : null) : null),
    requests: [],
    sessions: hasDesktopPages() ? readSessions(read(SESSIONS_KEY) ?? (isDemoMode() ? demoSessions() : null)) : [],

    setRules: (patch) => {
      const rules = readRules({ ...get().rules, ...patch });
      write(RULES_KEY, rules);
      set({ rules });
    },

    add: async (user, track) => {
      const request: SongRequest = { id: crypto.randomUUID(), user, track, state: "asking" };
      // Guests at a party can add songs while requests from chat are off, and then this switch isn't shown
      const { on, approve } = get().rules;
      if (on && approve) {
        set((s) => ({ requests: [...s.requests, request] }));
        useMessageStore.getState().show(`${user} requested “${track.title}”. Accept it in Settings > Chat and requests.`);
        return request;
      }
      const queued = await queueRequest(track, get().requests);
      if (!queued) return request;
      const added: SongRequest = { ...request, state: "waiting", queued };
      set((s) => ({ requests: [...s.requests, added] }));
      follow();
      return added;
    },

    accept: async (id) => {
      const request = get().requests.find((r) => r.id === id && r.state === "asking");
      if (!request) return true;
      const queued = await queueRequest(request.track, get().requests);
      if (!queued) return false;
      set((s) => ({ requests: s.requests.map((r) => (r.id === id ? { ...r, state: "waiting", queued } : r)) }));
      follow();
      return true;
    },

    remove: (id) => {
      const request = get().requests.find((r) => r.id === id);
      if (!request || request.state === "playing") return;
      set((s) => ({ requests: s.requests.filter((r) => r.id !== id) }));
      const player = usePlayerStore.getState();
      const at = request.queued ? player.localUpNext().indexOf(request.queued) : -1;
      if (at > 0) player.removeFromQueue(at - 1);
    },

    startStream: () => saveSessions(startSession(get().sessions, Date.now())),
    endStream: () => saveSessions(endSession(get().sessions, Date.now())),
    forgetStream: (startedAt) => {
      const session = get().sessions.find((s) => s.startedAt === startedAt);
      saveSessions(get().sessions.filter((s) => s !== session));
      // Another stream may have started meanwhile
      return () => session && saveSessions([...get().sessions, session].sort((a, b) => b.startedAt - a.startedAt));
    },
  };
});

/** Keeps requests in step with Up next, and the overlay in step with the requests. Only the main window has both. */
export function followRequests(): () => void {
  if (!hasDesktopPages()) return () => {};
  const stopPlayer = usePlayerStore.subscribe((s, before) => {
    if (s.queue === before.queue && s.track === before.track && s.localActive === before.localActive) return;
    const { requests } = useStreamStore.getState();
    if (!requests.some((r) => r.queued)) return;
    const next = followQueue(requests, s.localUpNext());
    if (next !== requests) useStreamStore.setState({ requests: next });
  });
  const share = (requests: SongRequest[]) => {
    invoke("sync_stream_requests", { requests: shownRequests(requests) }).catch(() => {});
  };
  // The server may still have some from before this window reloaded
  share(useStreamStore.getState().requests);
  const stopRequests = useStreamStore.subscribe((s, before) => {
    if (s.requests !== before.requests) share(s.requests);
  });
  return () => {
    stopPlayer();
    stopRequests();
  };
}
