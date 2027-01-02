import { invoke, listen } from "@/lib/ipc";
import { create } from "zustand";
import { mergePlaylists } from "@/lib/backup/backup";
import { DEMO_LIBRARY, DEMO_PLAYLISTS } from "@/lib/demo/demoLibrary";
import { keep } from "@/lib/keep";
import { readAndroidLibrary } from "@/lib/local/androidLibrary";
import { everyTrack, mergeHidden, splitHidden, type SplitLibrary } from "@/lib/local/hiddenCopies";
import { loadMeasured, withMeasured } from "@/lib/local/measured";
import { addRefs, moveItem, restoreRefs, toRef, type Playlist, type PlaylistFile, type TrackRef } from "@/lib/local/playlists";
import { type Rating, rateSong, readRatings } from "@/lib/local/ratings";
import { readRules, type SmartRules } from "@/lib/local/smartPlaylists";
import type { LocalTrack } from "@/lib/local/types";
import { getAndroidBridge, isAndroidRuntime, isDemoMode } from "@/lib/runtime";

export type LibraryStatus = "idle" | "loading" | "scanning" | "ready" | "needs-permission";

interface LibraryData {
  folders: string[];
  tracks: LocalTrack[];
}

/** Takes an edit back. Null when nothing was removed. */
export type Undo = (() => void) | null;

interface LibraryStore extends LibraryData, SplitLibrary, PlaylistFile {
  ratings: Rating[];
  /** Copies of songs that the library leaves out, also ones whose file isn't in it right now. */
  hidden: TrackRef[];
  status: LibraryStatus;
  /** Files read so far, while scanning. */
  progress: { done: number; total: number } | null;
  error: string | null;
  includeShort: boolean;

  /** Loads the saved library once, then checks for changes in the background. */
  init: () => Promise<void>;
  refresh: () => Promise<void>;
  addFolders: () => Promise<void>;
  /** A folder that Glint made. */
  addFolder: (path: string) => Promise<void>;
  removeFolder: (path: string) => Promise<void>;
  requestAndroidAccess: () => void;
  setIncludeShort: (include: boolean) => void;
  clearError: () => void;

  toggleFavorite: (track: LocalTrack, saved?: TrackRef) => Undo;
  /** Gives a song 1 to 5 stars, or none with 0. */
  rate: (track: LocalTrack, stars: number, saved?: Rating) => void;
  /** Takes copies out of the library. Their files, and everything that was saved about them, stay. */
  hideCopies: (tracks: LocalTrack[]) => void;
  showCopies: (paths: string[]) => void;
  /** Returns the new ID, or an empty one when it couldn't be made. */
  createPlaylist: (name: string, tracks?: LocalTrack[], rules?: SmartRules) => string;
  renamePlaylist: (id: string, name: string) => void;
  setRules: (id: string, rules: SmartRules) => void;
  deletePlaylist: (id: string) => Undo;
  /** `id` is null for favorites. Returns how many songs weren't there yet, or null when it couldn't be changed. */
  addToPlaylist: (id: string | null, tracks: LocalTrack[]) => number | null;
  /** `id` is null for favorites. */
  removeFromPlaylist: (id: string | null, indexes: number[]) => Undo;
  movePlaylistTrack: (id: string | null, from: number, to: number) => void;

  /** The saved playlists, for a backup. Throws when they couldn't be loaded. */
  readPlaylists: () => Promise<PlaylistFile>;
  /** Adds playlists and favorites from a backup. Throws when they can't be saved. */
  addPlaylists: (saved: PlaylistFile) => Promise<void>;
}

const SHORT_KEY = "glint_library_include_short";

export const useLibraryStore = create<LibraryStore>((set, get) => {
  let started = false;
  let playlistsLoaded = false;
  let loading: Promise<void> | null = null;
  let saving: Promise<void> = Promise.resolve();

  const fail = (err: unknown) => set({ error: err instanceof Error ? err.message : String(err) });

  /** Loads them only once, so a second load can't undo an edit. Tries again after an error. */
  const loadPlaylists = () => {
    if (playlistsLoaded) return Promise.resolve();
    loading ??= invoke<PlaylistFile>("load_playlists")
      .then((saved) => {
        const playlists = saved.playlists.map(({ rules, ...p }) => {
          const read = readRules(rules);
          return read ? { ...p, rules: read } : p;
        });
        const hidden = saved.hidden ?? [];
        set((s) => ({ favorites: saved.favorites, playlists, ratings: readRatings(saved.ratings ?? []), hidden, ...splitHidden(everyTrack(s), hidden) }));
        playlistsLoaded = true;
      })
      .finally(() => (loading = null));
    return loading;
  };

  const savePlaylists = () => {
    const { favorites, playlists, ratings, hidden } = get();
    const saved = saving.then(() => invoke<void>("save_playlists", { data: { favorites, playlists, ratings, hidden } }));
    saving = saved.catch(fail);
    return saved;
  };

  /** Applies an edit and saves it. Refuses while the saved file couldn't be read, so it isn't overwritten, and then returns false. */
  const edit = (change: (s: LibraryStore) => Partial<PlaylistFile & SplitLibrary>) => {
    if (!playlistsLoaded) {
      set({ error: "Your playlists couldn't be loaded, so changes can't be saved. Restart Glint and try again." });
      return false;
    }
    set(change(get()));
    if (isDemoMode()) return true; // kept until the page is reloaded
    savePlaylists().catch(() => {}); // already shown by `fail`
    return true;
  };

  const tracksOf = (id: string | null) => (id === null ? get().favorites : get().playlists.find((p) => p.id === id)?.tracks ?? []);

  const editTracks = (id: string | null, change: (tracks: TrackRef[]) => TrackRef[]) =>
    edit((s) =>
      id === null
        ? { favorites: change(s.favorites) }
        : { playlists: s.playlists.map((p) => (p.id === id ? { ...p, tracks: change(p.tracks) } : p)) }
    );

  const removeTracks = (id: string | null, indexes: number[]): Undo => {
    const before = tracksOf(id);
    const removed = new Set(indexes);
    if (!editTracks(id, (refs) => refs.filter((_, i) => !removed.has(i)))) return null;
    return () => void editTracks(id, (refs) => restoreRefs(refs, before, indexes));
  };

  const measured = (data: LibraryData) => ({ ...data, ...splitHidden(withMeasured(data.tracks), get().hidden) });

  const setHidden = (hidden: TrackRef[]) => void edit((s) => ({ hidden, ...splitHidden(everyTrack(s), hidden) }));

  /** Runs a desktop command that scans and returns the updated library. */
  const scan = async (command: string, args: Record<string, unknown> = {}) => {
    set({ status: "scanning", progress: null, error: null });
    const unlisten = await listen<[number, number]>("glint-library-progress", ({ payload: [done, total] }) =>
      set({ progress: { done, total } })
    );
    try {
      set(measured(await invoke<LibraryData>(command, args)));
    } catch (err) {
      fail(err);
    }
    unlisten();
    set({ status: "ready", progress: null });
  };

  /** What the phone's music looked like when it was last read. */
  let androidVersion = "";
  const readAndroid = async () => {
    // Read first, so music added in the meantime counts as new the next time
    const version = getAndroidBridge()?.getMusicVersion?.() ?? "";
    if (getAndroidBridge()?.getMusicPermissionState?.() !== "granted") {
      set({ status: "needs-permission", tracks: [], hiddenTracks: [] });
      return;
    }
    set({ status: get().tracks.length > 0 ? "scanning" : "loading", error: null });
    try {
      const all = await readAndroidLibrary(get().includeShort);
      set((s) => splitHidden(all, s.hidden));
      androidVersion = version;
    } catch (err) {
      fail(err);
    }
    set({ status: "ready" });
  };
  /** One at a time, because each answer can only be read once. */
  let androidReads: Promise<void> = Promise.resolve();
  const loadAndroid = () => (androidReads = androidReads.then(readAndroid));

  return {
    folders: [],
    tracks: [],
    hiddenTracks: [],
    favorites: [],
    playlists: [],
    ratings: [],
    hidden: [],
    status: "idle",
    progress: null,
    error: null,
    // Tests load this without a browser
    includeShort: globalThis.localStorage?.getItem(SHORT_KEY) === "1",

    init: async () => {
      if (started) return;
      started = true;
      if (isDemoMode()) {
        set({ tracks: DEMO_LIBRARY, ...DEMO_PLAYLISTS, status: "ready" });
        playlistsLoaded = true;
        return;
      }
      const playlists = loadPlaylists().catch(fail);
      if (isAndroidRuntime()) {
        // The user may grant access in Android's settings, or add music, while Glint is in the background
        document.addEventListener("visibilitychange", () => {
          if (document.hidden) return;
          const version = getAndroidBridge()?.getMusicVersion?.();
          if (get().status === "ready" && version && version === androidVersion) return;
          void loadAndroid();
        });
        await loadAndroid();
      } else {
        set({ status: "loading" });
        try {
          await loadMeasured();
          const library = await invoke<LibraryData>("library_load");
          // Or hidden copies would show up for a moment
          await playlists;
          set(measured(library));
          set({ status: "ready" });
          if (get().folders.length > 0) await scan("library_rescan");
        } catch (err) {
          fail(err);
          set({ status: "ready" });
        }
      }
      await playlists;
    },

    refresh: () => (isAndroidRuntime() ? loadAndroid() : scan("library_rescan")),

    addFolders: async () => {
      try {
        const paths = await invoke<string[]>("pick_local_media", { folder: true });
        if (paths.length > 0) await scan("library_add_folders", { paths });
      } catch (err) {
        fail(err);
      }
    },

    addFolder: (path) => scan("library_add_folders", { paths: [path] }),

    removeFolder: (path) => scan("library_remove_folder", { path }),

    requestAndroidAccess: () => {
      const bridge = getAndroidBridge();
      if (!bridge?.requestMusicPermission) return;
      window.addEventListener("glint-music-permission", () => void loadAndroid(), { once: true });
      bridge.requestMusicPermission();
    },

    setIncludeShort: (includeShort) => {
      keep(SHORT_KEY, includeShort ? "1" : "0");
      set({ includeShort });
      void loadAndroid();
    },

    clearError: () => set({ error: null }),

    toggleFavorite: (track, saved) => {
      const path = saved?.path ?? track.path;
      const at = get().favorites.flatMap((r, i) => (r.path === path ? [i] : []));
      if (at.length > 0) return removeTracks(null, at);
      editTracks(null, (refs) => addRefs(refs, [track], everyTrack(get())));
      return null;
    },

    rate: (track, stars, saved) => void edit((s) => ({ ratings: rateSong(s.ratings ?? [], toRef(track), stars, saved) })),

    hideCopies: (tracks) => setHidden(mergeHidden(get().hidden, tracks.map(toRef))),

    showCopies: (paths) => setHidden(get().hidden.filter((r) => !paths.includes(r.path))),

    createPlaylist: (name, tracks = [], rules) => {
      const playlist: Playlist = {
        id: crypto.randomUUID(),
        name: name.trim() || "New playlist",
        createdAt: Date.now(),
        tracks: addRefs([], tracks),
        ...(rules && { rules }),
      };
      return edit((s) => ({ playlists: [...s.playlists, playlist] })) ? playlist.id : "";
    },

    renamePlaylist: (id, name) => {
      if (!name.trim()) return;
      edit((s) => ({ playlists: s.playlists.map((p) => (p.id === id ? { ...p, name: name.trim() } : p)) }));
    },

    setRules: (id, rules) => void edit((s) => ({ playlists: s.playlists.map((p) => (p.id === id ? { ...p, rules } : p)) })),

    deletePlaylist: (id) => {
      const index = get().playlists.findIndex((p) => p.id === id);
      const playlist = get().playlists[index];
      if (!playlist || !edit((s) => ({ playlists: s.playlists.filter((p) => p.id !== id) }))) return null;
      return () =>
        void edit(({ playlists }) =>
          // A backup may have brought it back
          playlists.some((p) => p.id === id) ? {} : { playlists: [...playlists.slice(0, index), playlist, ...playlists.slice(index)] }
        );
    },

    addToPlaylist: (id, tracks) => {
      const before = tracksOf(id).length;
      return editTracks(id, (refs) => addRefs(refs, tracks, everyTrack(get()))) ? tracksOf(id).length - before : null;
    },

    removeFromPlaylist: removeTracks,

    movePlaylistTrack: (id, from, to) => void editTracks(id, (refs) => moveItem(refs, from, to)),

    readPlaylists: async () => {
      await loadPlaylists();
      const { favorites, playlists, ratings, hidden } = get();
      return { favorites, playlists, ratings, hidden };
    },

    addPlaylists: async (saved) => {
      await loadPlaylists();
      set((s) => {
        const merged = mergePlaylists(s, saved);
        return { ...merged, ...splitHidden(everyTrack(s), merged.hidden ?? []) };
      });
      if (!isDemoMode()) await savePlaylists();
    },
  };
});
