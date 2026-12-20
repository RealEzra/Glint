import { create } from "zustand";

export interface TrackBookmark {
  id: string;
  timeMs: number;
  label: string;
}

export interface TrackNoteEntry {
  note: string;
  bookmarks: TrackBookmark[];
}

export interface ListeningRecord {
  trackId: string;
  name: string;
  artist: string;
  albumArt?: string;
  durationMs: number;
  playedAt: number;
}

const STORAGE_KEY_NOTES = "glint_companion_notes_v1";
const STORAGE_KEY_STATS = "glint_companion_stats_v1";

function loadNotes(): Record<string, TrackNoteEntry> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_NOTES);
    return raw ? (JSON.parse(raw) as Record<string, TrackNoteEntry>) : {};
  } catch {
    return {};
  }
}

function saveNotes(notes: Record<string, TrackNoteEntry>) {
  try {
    localStorage.setItem(STORAGE_KEY_NOTES, JSON.stringify(notes));
  } catch {
    // ignore
  }
}

function loadStats(): ListeningRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_STATS);
    return raw ? (JSON.parse(raw) as ListeningRecord[]) : [];
  } catch {
    return [];
  }
}

function saveStats(records: ListeningRecord[]) {
  try {
    localStorage.setItem(STORAGE_KEY_STATS, JSON.stringify(records.slice(-2000)));
  } catch {
    // ignore
  }
}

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

  listeningHistory: ListeningRecord[];
  recordPlay: (entry: ListeningRecord) => void;
  clearStats: () => void;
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

  listeningHistory: loadStats(),
  recordPlay: (entry) => {
    const next = [...get().listeningHistory, entry];
    saveStats(next);
    set({ listeningHistory: next });
  },
  clearStats: () => {
    saveStats([]);
    set({ listeningHistory: [] });
  },
}));
