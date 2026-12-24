import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { mergePlaylists } from "@/lib/backup/backup";
import { DEMO_LIBRARY, DEMO_PLAYLISTS } from "@/lib/demo/demoLibrary";
import { readAndroidLibrary } from "@/lib/local/androidLibrary";
import { addRefs, moveItem, type Playlist, type PlaylistFile, type TrackRef } from "@/lib/local/playlists";
import { readRules, type SmartRules } from "@/lib/local/smartPlaylists";
import type { LocalTrack } from "@/lib/local/types";
import { getAndroidBridge, isAndroidRuntime, isDemoMode } from "@/lib/runtime";

export type LibraryStatus = "idle" | "loading" | "scanning" | "ready" | "needs-permission";

interface LibraryData {
  folders: string[];
  tracks: LocalTrack[];
}

interface LibraryStore extends LibraryData, PlaylistFile {
  status: LibraryStatus;
  /** Files read so far, while scanning. */
  progress: { done: number; total: number } | null;
  error: string | null;
  includeShort: boolean;

  /** Loads the saved library once, then checks for changes in the background. */
  init: () => Promise<void>;
  refresh: () => Promise<void>;
  addFolders: () => Promise<void>;
  removeFolder: (path: string) => Promise<void>;
  requestAndroidAccess: () => void;
  setIncludeShort: (include: boolean) => void;
  clearError: () => void;

  toggleFavorite: (track: LocalTrack, saved?: TrackRef) => void;
  createPlaylist: (name: string, tracks?: LocalTrack[], rules?: SmartRules) => string;
  renamePlaylist: (id: string, name: string) => void;
  setRules: (id: string, rules: SmartRules) => void;
  deletePlaylist: (id: string) => void;
  /** `id` is null for favorites. */
  addToPlaylist: (id: string | null, tracks: LocalTrack[]) => void;
  /** `id` is null for favorites. */
  removeFromPlaylist: (id: string | null, indexes: number[]) => void;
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
        set({ favorites: saved.favorites, playlists });
        playlistsLoaded = true;
      })
      .finally(() => (loading = null));
    return loading;
  };

  const savePlaylists = () => {
    const { favorites, playlists } = get();
    const saved = saving.then(() => invoke<void>("save_playlists", { data: { favorites, playlists } }));
    saving = saved.catch(fail);
    return saved;
  };

  /** Applies an edit and saves it. Refuses while the saved file couldn't be read, so it isn't overwritten. */
  const edit = (change: (s: PlaylistFile) => Partial<PlaylistFile>) => {
    if (!playlistsLoaded) {
      set({ error: "Your playlists couldn't be loaded, so changes can't be saved. Restart Glint and try again." });
      return;
    }
    set(change(get()));
    if (isDemoMode()) return; // kept until the page is reloaded
    savePlaylists().catch(() => {}); // already shown by `fail`
  };

  const editTracks = (id: string | null, change: (tracks: TrackRef[]) => TrackRef[]) =>
    edit((s) =>
      id === null
        ? { favorites: change(s.favorites) }
        : { playlists: s.playlists.map((p) => (p.id === id ? { ...p, tracks: change(p.tracks) } : p)) }
    );

  /** Runs a desktop command that scans and returns the updated library. */
  const scan = async (command: string, args: Record<string, unknown> = {}) => {
    set({ status: "scanning", progress: null, error: null });
    const unlisten = await listen<[number, number]>("glint-library-progress", ({ payload: [done, total] }) =>
      set({ progress: { done, total } })
    );
    try {
      set(await invoke<LibraryData>(command, args));
    } catch (err) {
      fail(err);
    }
    unlisten();
    set({ status: "ready", progress: null });
  };

  const loadAndroid = async () => {
    if (getAndroidBridge()?.getMusicPermissionState?.() !== "granted") {
      set({ status: "needs-permission", tracks: [] });
      return;
    }
    set({ status: get().tracks.length > 0 ? "scanning" : "loading", error: null });
    try {
      set({ tracks: await readAndroidLibrary(get().includeShort) });
    } catch (err) {
      fail(err);
    }
    set({ status: "ready" });
  };

  return {
    folders: [],
    tracks: [],
    favorites: [],
    playlists: [],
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
          if (!document.hidden) void loadAndroid();
        });
        await loadAndroid();
      } else {
        set({ status: "loading" });
        try {
          set(await invoke<LibraryData>("library_load"));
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

    removeFolder: (path) => scan("library_remove_folder", { path }),

    requestAndroidAccess: () => {
      const bridge = getAndroidBridge();
      if (!bridge?.requestMusicPermission) return;
      window.addEventListener("glint-music-permission", () => void loadAndroid(), { once: true });
      bridge.requestMusicPermission();
    },

    setIncludeShort: (includeShort) => {
      localStorage.setItem(SHORT_KEY, includeShort ? "1" : "0");
      set({ includeShort });
      void loadAndroid();
    },

    clearError: () => set({ error: null }),

    toggleFavorite: (track, saved) => {
      const path = saved?.path ?? track.path;
      editTracks(null, (refs) =>
        refs.some((r) => r.path === path) ? refs.filter((r) => r.path !== path) : addRefs(refs, [track])
      );
    },

    createPlaylist: (name, tracks = [], rules) => {
      const playlist: Playlist = {
        id: crypto.randomUUID(),
        name: name.trim() || "New playlist",
        createdAt: Date.now(),
        tracks: addRefs([], tracks),
        ...(rules && { rules }),
      };
      edit((s) => ({ playlists: [...s.playlists, playlist] }));
      return playlist.id;
    },

    renamePlaylist: (id, name) => {
      if (!name.trim()) return;
      edit((s) => ({ playlists: s.playlists.map((p) => (p.id === id ? { ...p, name: name.trim() } : p)) }));
    },

    setRules: (id, rules) => edit((s) => ({ playlists: s.playlists.map((p) => (p.id === id ? { ...p, rules } : p)) })),

    deletePlaylist: (id) => edit((s) => ({ playlists: s.playlists.filter((p) => p.id !== id) })),

    addToPlaylist: (id, tracks) => editTracks(id, (refs) => addRefs(refs, tracks)),

    removeFromPlaylist: (id, indexes) => {
      const removed = new Set(indexes);
      editTracks(id, (refs) => refs.filter((_, i) => !removed.has(i)));
    },

    movePlaylistTrack: (id, from, to) => editTracks(id, (refs) => moveItem(refs, from, to)),

    readPlaylists: async () => {
      await loadPlaylists();
      const { favorites, playlists } = get();
      return { favorites, playlists };
    },

    addPlaylists: async (saved) => {
      await loadPlaylists();
      set(mergePlaylists(get(), saved));
      if (!isDemoMode()) await savePlaylists();
    },
  };
});
