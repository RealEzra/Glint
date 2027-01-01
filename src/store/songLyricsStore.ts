import { create } from "zustand";
import { changeSong, type ChosenLyrics, mergeSongLyrics, type SongLyricsMap, type SongName } from "@/lib/lyrics/songLyrics";

const KEY = "glint_song_lyrics_v1";

function load(): SongLyricsMap {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return typeof saved === "object" && saved && !Array.isArray(saved) ? mergeSongLyrics({}, saved as SongLyricsMap) : {};
  } catch {
    return {};
  }
}

interface SongLyricsStore {
  songs: SongLyricsMap;
  setOffset: (song: SongName, offsetMs: number) => void;
  /** Null goes back to finding them automatically. Throws when they can't be saved. */
  choose: (song: SongName, lyrics: ChosenLyrics | null) => void;
  /** Adds songs from a backup. Throws when they can't be saved. */
  add: (saved: SongLyricsMap) => void;
}

/** Lyrics and timing that people set for single songs. */
export const useSongLyricsStore = create<SongLyricsStore>((set, get) => {
  const save = (songs: SongLyricsMap) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(songs));
    } catch {
      throw new Error("There's no room left to save lyrics.");
    }
    set({ songs });
  };
  return {
    songs: load(),
    setOffset: (song, offsetMs) => save(changeSong(get().songs, song, { offsetMs })),
    // The old timing was for other lyrics
    choose: (song, lyrics) => save(changeSong(get().songs, song, { lyrics, offsetMs: 0 })),
    add: (saved) => save(mergeSongLyrics(get().songs, saved)),
  };
});

// The mini widget is a window of its own
window.addEventListener("storage", (e) => {
  if (e.key === KEY) useSongLyricsStore.setState({ songs: load() });
});
