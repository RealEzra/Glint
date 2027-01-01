import { playMadeUp } from "@/dev/sims/song";
import type { Sim } from "@/dev/sims/types";
import { usePlayerStore } from "@/store/playerStore";

/** What the systems call these apps. playerStore turns them into names. */
const APPS = [
  { id: "Spotify", name: "Spotify" }, { id: "chrome.exe", name: "A browser" }, { id: "AppleMusic", name: "Apple Music" },
  { id: "TIDAL", name: "TIDAL" }, { id: "vlc.exe", name: "VLC" }, { id: "some.unknown.player", name: "An app Glint doesn't know" },
] as const;

const group = "Player" as const;
export const PLAYER_SIMS: Sim[] = [
  { id: "song-from", group, name: "Song from another app", choices: APPS, run: (from) => playMadeUp({ from }) },
  { id: "song-no-cover", group, name: "Song without a cover", run: () => playMadeUp({ title: "No Picture", cover: null }) },
  {
    id: "song-long", group, name: "Very long names",
    run: () => playMadeUp({
      title: "The Extraordinarily Long and Winding Title of a Song That Nobody Could Ever Remember, Part Two (Live at the Old Town Hall, 2019 Remaster) [Deluxe Edition]",
      artist: "The Philharmonic Orchestra of a Small Town by the Sea, Somebody Else, Another One & Their Many Friends feat. Everyone",
      album: "Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft",
    }),
  },
  { id: "song-scripts", group, name: "Names in other scripts", run: () => playMadeUp({ title: "夜の海 · Ночь · ليل · 밤 🌙", artist: "青いラジオ & فيروز", album: "שירים" }) },
  { id: "song-no-artist", group, name: "No artist or album", run: () => playMadeUp({ title: "recording_0042", artist: "", album: "", cover: null }) },
  { id: "song-no-length", group, name: "Unknown length", about: "Like a radio station.", run: () => playMadeUp({ title: "Night Radio", artist: "On air", durationMs: 0 }) },
  { id: "song-hours", group, name: "Three hours long", run: () => playMadeUp({ title: "One Long Mix", durationMs: 3 * 3_600_000 + 723_000, positionMs: 3_540_000 }) },
  {
    id: "song-ends", group, name: "Song ends in 5 seconds", choices: [{ id: "next", name: "Then the next one" }, { id: "stop", name: "Then nothing" }],
    run: (then) => playMadeUp({ durationMs: 60_000, positionMs: 55_000, stops: then === "stop" }),
  },
  { id: "nothing", group, name: "Nothing plays", run: () => {
    playMadeUp();
    usePlayerStore.setState({ track: null, isPlaying: false, queue: [], progressMs: 0, sourceLabel: "Waiting for media..." });
  } },
  {
    id: "play-error", group, name: "Playback error",
    choices: [{ id: "file", name: "The file is gone" }, { id: "app", name: "The app doesn't answer" }],
    run: (what) => usePlayerStore.setState({ actionError: what === "file" ? "This song's file can't be found. It may have been moved or deleted." : "Nothing is playing yet. Start a song in another app, or choose one in Library." }),
  },
];
