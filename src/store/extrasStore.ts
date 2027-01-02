import { create } from "zustand";
import { declineBackup } from "@/lib/backup/declined";
import { type BackupData, mergeNotes, mergePinned } from "@/lib/backup/backup";
import { countsFrom, splitPlays } from "@/lib/history/countedApps";
import { addPlays, clearHistory, deletePlays, loadHistory, saveImport, savePlay } from "@/lib/history/historyDb";
import type { ListeningRecord } from "@/lib/history/types";
import { keep } from "@/lib/keep";
import { isDemoMode } from "@/lib/runtime";
import { largeSpotifyCover } from "@/lib/spotifyCover";

export interface TrackBookmark {
  id: string;
  timeMs: number;
  label: string;
}

export interface TrackNoteEntry {
  note: string;
  bookmarks: TrackBookmark[];
}

export type PinnedKind = "playlist" | "album" | "artist" | "track";

export interface PinnedCollection {
  uri: string;
  kind: PinnedKind;
  title: string;
  coverUrl: string | null;
  spotifyUrl: string;
  addedAt: number;
}

export function parseSpotifyShareInput(
  input: string
): { uri: string; kind: PinnedKind; spotifyUrl: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const uriMatch = trimmed.match(/^spotify:(playlist|album|artist|track):([A-Za-z0-9]{10,})$/);
  if (uriMatch) {
    const kind = uriMatch[1] as PinnedKind;
    const id = uriMatch[2];
    return {
      uri: `spotify:${kind}:${id}`,
      kind,
      spotifyUrl: `https://open.spotify.com/${kind}/${id}`,
    };
  }

  const urlMatch = trimmed.match(
    /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|album|artist|track)\/([A-Za-z0-9]{10,})/
  );
  if (urlMatch) {
    const kind = urlMatch[1] as PinnedKind;
    const id = urlMatch[2];
    return {
      uri: `spotify:${kind}:${id}`,
      kind,
      spotifyUrl: `https://open.spotify.com/${kind}/${id}`,
    };
  }

  return null;
}

const STORAGE_KEY_NOTES = "glint_companion_notes_v1";
const STORAGE_KEY_PINNED = "glint_pinned_collections_v1";
/** Not one of the settings, so a backup from another day can't start sharing an app's plays again. */
const STORAGE_KEY_IGNORED = "glint_ignored_apps_v1";
/** Plays that were removed while they still ran, which would be saved again. */
const removed = new Set<number>();
/** Told when the stats are cleared, so a song that's playing starts counting from zero. */
const clearListeners = new Set<() => void>();
export function onStatsCleared(listener: () => void): () => void {
  clearListeners.add(listener);
  return () => void clearListeners.delete(listener);
}

function loadNotes(): Record<string, TrackNoteEntry> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_NOTES);
    return raw ? (JSON.parse(raw) as Record<string, TrackNoteEntry>) : {};
  } catch {
    return {};
  }
}

function saveNotes(notes: Record<string, TrackNoteEntry>) {
  keep(STORAGE_KEY_NOTES, JSON.stringify(notes));
}

function loadPinned(): PinnedCollection[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PINNED);
    return raw ? (JSON.parse(raw) as PinnedCollection[]) : [];
  } catch {
    return [];
  }
}

function savePinned(items: PinnedCollection[]) {
  keep(STORAGE_KEY_PINNED, JSON.stringify(items));
}

function loadIgnored(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY_IGNORED) ?? "[]");
    return Array.isArray(saved) ? saved.filter((app) => typeof app === "string" && app) : [];
  } catch {
    return [];
  }
}

const byTime = (a: ListeningRecord, b: ListeningRecord) => a.playedAt - b.playedAt;

interface ExtrasStore {
  sleepEndsAt: number | null;
  sleepEndOfTrack: boolean;
  setSleepMinutes: (minutes: number) => void;
  setSleepEndOfTrack: () => void;
  cancelSleepTimer: () => void;

  loopTrackId: string | null;
  loopA: number | null;
  loopB: number | null;
  setLoopA: (trackId: string, ms: number) => void;
  setLoopB: (trackId: string, ms: number) => void;
  /** Both ends at once, instead of any loop before it. */
  setLoop: (trackId: string, from: number, to: number) => void;
  clearLoop: () => void;

  pomodoroMode: "focus" | "break";
  pomodoroDurationSec: number;
  pomodoroRemainingSec: number;
  pomodoroRunning: boolean;
  pomodoroAutoPause: boolean;
  setPomodoroPreset: (minutes: number, mode: "focus" | "break") => void;
  togglePomodoro: () => void;
  resetPomodoro: () => void;
  setPomodoroAutoPause: (enabled: boolean) => void;
  tickPomodoro: () => boolean;

  trackNotes: Record<string, TrackNoteEntry>;
  saveTrackNote: (trackId: string, note: string) => void;
  addBookmark: (trackId: string, timeMs: number, label: string) => void;
  removeBookmark: (trackId: string, bookmarkId: string) => void;

  /** The plays that count, oldest first. */
  listeningHistory: ListeningRecord[];
  /** Plays of apps that don't count. */
  leftOutPlays: ListeningRecord[];
  ignoredApps: string[];
  setAppCounts: (app: string, counts: boolean) => void;
  /** The saved plays could be read, so what's in the list is all there is. */
  historyLoaded: boolean;
  /** The last play couldn't be saved, so it will be gone after a restart. */
  historyError: boolean;
  loadHistory: () => Promise<void>;
  /** Adds a play, or updates the one that began at the same moment. */
  recordPlay: (entry: ListeningRecord) => void;
  /** Returns a way to take it back. */
  removePlay: (play: ListeningRecord) => () => void;
  clearStats: () => Promise<void>;
  /** Adds plays from a file. Throws when they can't be saved, and then adds none. */
  importPlays: (plays: ListeningRecord[], progress: (saved: number) => void) => Promise<void>;
  removeImport: (importId: number) => Promise<void>;

  pinnedCollections: PinnedCollection[];
  pinSpotifyLink: (input: string) => Promise<{ ok: boolean; error?: string }>;
  unpinCollection: (uri: string) => void;

  /** Adds notes, pins and plays from a backup. Throws if they can't be saved. */
  restore: (data: Pick<BackupData, "notes" | "pinned" | "plays">) => Promise<void>;
}

export const useExtrasStore = create<ExtrasStore>((set, get) => ({
  sleepEndsAt: null,
  sleepEndOfTrack: false,
  setSleepMinutes: (minutes) =>
    set({ sleepEndsAt: Date.now() + minutes * 60_000, sleepEndOfTrack: false }),
  setSleepEndOfTrack: () => set({ sleepEndsAt: null, sleepEndOfTrack: true }),
  cancelSleepTimer: () => set({ sleepEndsAt: null, sleepEndOfTrack: false }),

  loopTrackId: null,
  loopA: null,
  loopB: null,
  setLoopA: (trackId, ms) => {
    const { loopTrackId, loopB } = get();
    set({
      loopTrackId: trackId,
      loopA: ms,
      loopB: loopTrackId === trackId && loopB !== null && loopB > ms + 500 ? loopB : null,
    });
  },
  setLoopB: (trackId, ms) => {
    const { loopTrackId, loopA } = get();
    if (loopTrackId !== trackId || loopA === null || ms <= loopA + 500) return;
    set({ loopB: ms });
  },
  setLoop: (loopTrackId, loopA, loopB) => set({ loopTrackId, loopA, loopB }),
  clearLoop: () => set({ loopTrackId: null, loopA: null, loopB: null }),

  pomodoroMode: "focus",
  pomodoroDurationSec: 25 * 60,
  pomodoroRemainingSec: 25 * 60,
  pomodoroRunning: false,
  pomodoroAutoPause: true,
  setPomodoroPreset: (minutes, mode) =>
    set({
      pomodoroMode: mode,
      pomodoroDurationSec: minutes * 60,
      pomodoroRemainingSec: minutes * 60,
      pomodoroRunning: false,
    }),
  togglePomodoro: () => set((s) => ({ pomodoroRunning: !s.pomodoroRunning })),
  resetPomodoro: () =>
    set((s) => ({ pomodoroRemainingSec: s.pomodoroDurationSec, pomodoroRunning: false })),
  setPomodoroAutoPause: (pomodoroAutoPause) => set({ pomodoroAutoPause }),
  tickPomodoro: () => {
    const { pomodoroRunning, pomodoroRemainingSec } = get();
    if (!pomodoroRunning) return false;
    if (pomodoroRemainingSec <= 1) {
      set({ pomodoroRemainingSec: 0, pomodoroRunning: false });
      return true;
    }
    set({ pomodoroRemainingSec: pomodoroRemainingSec - 1 });
    return false;
  },

  trackNotes: loadNotes(),
  saveTrackNote: (trackId, note) => {
    const current = get().trackNotes;
    const existing = current[trackId] ?? { note: "", bookmarks: [] };
    const updated = { ...current, [trackId]: { ...existing, note } };
    saveNotes(updated);
    set({ trackNotes: updated });
  },
  addBookmark: (trackId, timeMs, label) => {
    const current = get().trackNotes;
    const existing = current[trackId] ?? { note: "", bookmarks: [] };
    const bm: TrackBookmark = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timeMs,
      label: label.trim() || "Bookmark",
    };
    const updated = {
      ...current,
      [trackId]: {
        ...existing,
        bookmarks: [...existing.bookmarks, bm].sort((a, b) => a.timeMs - b.timeMs),
      },
    };
    saveNotes(updated);
    set({ trackNotes: updated });
  },
  removeBookmark: (trackId, bookmarkId) => {
    const current = get().trackNotes;
    const existing = current[trackId];
    if (!existing) return;
    const updated = {
      ...current,
      [trackId]: {
        ...existing,
        bookmarks: existing.bookmarks.filter((b) => b.id !== bookmarkId),
      },
    };
    saveNotes(updated);
    set({ trackNotes: updated });
  },

  listeningHistory: [],
  leftOutPlays: [],
  ignoredApps: loadIgnored(),
  setAppCounts: (app, counts) => {
    const { ignoredApps, listeningHistory, leftOutPlays } = get();
    const others = ignoredApps.filter((a) => a !== app);
    const ignored = counts ? others : [...others, app];
    keep(STORAGE_KEY_IGNORED, ignored.length > 0 ? JSON.stringify(ignored) : null);
    const { counted, leftOut } = splitPlays([...listeningHistory, ...leftOutPlays].sort(byTime), ignored);
    set({ ignoredApps: ignored, listeningHistory: counted, leftOutPlays: leftOut });
  },
  historyLoaded: false,
  historyError: false,
  loadHistory: async () => {
    // The demo shows made-up plays, which shouldn't be kept
    if (isDemoMode()) return;
    try {
      const saved = await loadHistory(true);
      // Keep plays from while it was loading
      const known = new Set(saved.map((p) => p.playedAt));
      set((s) => {
        const { counted, leftOut } = splitPlays(saved, s.ignoredApps);
        return { historyLoaded: true, listeningHistory: [...counted, ...s.listeningHistory.filter((p) => !known.has(p.playedAt))], leftOutPlays: leftOut };
      });
    } catch (e) {
      console.warn("Couldn't load the listening history:", e);
      set({ historyError: true });
    }
  },
  recordPlay: (entry) => {
    if (removed.has(entry.playedAt)) return;
    const history = get().listeningHistory;
    // Only the newest play still changes. Ones after it are from a time when the clock was ahead.
    let at = history.length;
    while (at > 0 && history[at - 1].playedAt > entry.playedAt) at--;
    const known = history[at - 1]?.playedAt === entry.playedAt;
    set({ listeningHistory: [...history.slice(0, known ? at - 1 : at), entry, ...history.slice(at)] });
    if (isDemoMode()) return;
    savePlay(entry).then(
      () => set({ historyError: false }),
      (e) => {
        console.warn("Couldn't save a play:", e);
        set({ historyError: true });
      }
    );
  },
  removePlay: (play) => {
    const { playedAt } = play;
    removed.add(playedAt);
    set((s) => ({ listeningHistory: s.listeningHistory.filter((p) => p.playedAt !== playedAt) }));
    const saving = (work: Promise<void>) => work.then(() => set({ historyError: false }), (e) => {
      console.warn("Couldn't change the listening history:", e);
      set({ historyError: true });
    });
    const gone = isDemoMode() ? Promise.resolve() : saving(deletePlays([playedAt]));
    return () => {
      removed.delete(playedAt);
      // Its app may have stopped counting since
      set((s) => {
        const list = countsFrom(play.source, s.ignoredApps) ? "listeningHistory" : "leftOutPlays";
        return { [list]: [...s[list].filter((p) => p.playedAt !== playedAt), play].sort(byTime) };
      });
      if (!isDemoMode()) void gone.then(() => saving(savePlay(play)));
    };
  },
  clearStats: async () => {
    // The one that runs would be saved again, with the time from before
    const { listeningHistory: plays } = get();
    const running = plays[plays.length - 1];
    if (running) removed.add(running.playedAt);
    for (const listener of clearListeners) listener();
    set({ listeningHistory: [], leftOutPlays: [] });
    if (isDemoMode()) return;
    try {
      await clearHistory();
    } catch (e) {
      set({ historyError: true });
      throw e;
    }
  },

  importPlays: async (plays, progress) => {
    if (!isDemoMode()) await saveImport(plays, progress);
    set((s) => {
      const { counted, leftOut } = splitPlays(plays, s.ignoredApps);
      const added = (now: ListeningRecord[], more: ListeningRecord[]) => (more.length > 0 ? [...now, ...more].sort(byTime) : now);
      return { listeningHistory: added(s.listeningHistory, counted), leftOutPlays: added(s.leftOutPlays, leftOut) };
    });
  },
  removeImport: async (importId) => {
    const { listeningHistory, leftOutPlays } = get();
    const gone = [...listeningHistory, ...leftOutPlays].filter((p) => p.importId === importId);
    if (!isDemoMode()) await deletePlays(gone.map((p) => p.playedAt));
    // Or else Glint would think that they were lost and offer its last backup
    declineBackup(Date.now());
    const without = (plays: ListeningRecord[]) => plays.filter((p) => p.importId !== importId);
    set((s) => ({ listeningHistory: without(s.listeningHistory), leftOutPlays: without(s.leftOutPlays) }));
  },

  pinnedCollections: loadPinned(),
  pinSpotifyLink: async (input) => {
    const parsed = parseSpotifyShareInput(input);
    if (!parsed) {
      return {
        ok: false,
        error: "Paste a valid Spotify playlist, album, artist, or track URL/URI.",
      };
    }

    let title = `${parsed.kind[0].toUpperCase()}${parsed.kind.slice(1)}`;
    let coverUrl: string | null = null;
    try {
      const res = await fetch(
        `https://open.spotify.com/oembed?url=${encodeURIComponent(parsed.spotifyUrl)}`
      );
      if (res.ok) {
        const data = (await res.json()) as { title?: string; thumbnail_url?: string };
        if (typeof data.title === "string" && data.title.trim()) {
          title = data.title.trim();
        }
        if (typeof data.thumbnail_url === "string") {
          coverUrl = largeSpotifyCover(data.thumbnail_url);
        }
      }
    } catch {
      // keep fallback title if offline
    }

    const existing = get().pinnedCollections.filter((c) => c.uri !== parsed.uri);
    const next: PinnedCollection[] = [
      {
        uri: parsed.uri,
        kind: parsed.kind,
        title,
        coverUrl,
        spotifyUrl: parsed.spotifyUrl,
        addedAt: Date.now(),
      },
      ...existing,
    ];
    savePinned(next);
    set({ pinnedCollections: next });
    return { ok: true };
  },
  unpinCollection: (uri) => {
    const next = get().pinnedCollections.filter((c) => c.uri !== uri);
    savePinned(next);
    set({ pinnedCollections: next });
  },

  restore: async ({ notes, pinned, plays }) => {
    const known = new Set(get().listeningHistory.map((p) => p.playedAt));
    const saved = isDemoMode() ? plays.filter((p) => !known.has(p.playedAt)) : await addPlays(plays);
    set((s) => {
      const stored = new Set(saved.map((p) => p.playedAt));
      const unsaved = [...s.listeningHistory, ...s.leftOutPlays].filter((p) => !stored.has(p.playedAt));
      const { counted, leftOut } = splitPlays([...saved, ...unsaved].sort(byTime), s.ignoredApps);
      return { listeningHistory: counted, leftOutPlays: leftOut };
    });

    const trackNotes = mergeNotes(get().trackNotes, notes);
    const pinnedCollections = mergePinned(get().pinnedCollections, pinned);
    // Not saveNotes or savePinned, which don't stop the restore when storage is full
    localStorage.setItem(STORAGE_KEY_NOTES, JSON.stringify(trackNotes));
    set({ trackNotes });
    localStorage.setItem(STORAGE_KEY_PINNED, JSON.stringify(pinnedCollections));
    set({ pinnedCollections });
  },
}));

/** Whether plays from the player's current source are kept and shared. */
export const appCounts = (source: string | undefined): boolean => countsFrom(source, useExtrasStore.getState().ignoredApps);
