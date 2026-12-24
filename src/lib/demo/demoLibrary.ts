import { DEMO_TRACKS, makeCoverSvg, type CoverMotif } from "@/lib/demo/demoData";
import { toRef, type PlaylistFile } from "@/lib/local/playlists";
import { NO_RULES } from "@/lib/local/smartPlaylists";
import type { LocalTrack } from "@/lib/local/types";
import type { LyricsResult } from "@/lib/lyrics/lrclib";

interface DemoAlbum {
  artist: string;
  title: string;
  year: number;
  genre: string;
  /** Left out for albums that are already in DEMO_TRACKS. */
  cover?: [c1: string, c2: string, c3: string, label: string, accent: string, motif: CoverMotif];
  /** Sung on every song of the album that has no lyrics of its own. */
  lyrics?: string[];
  songs: [title: string, seconds: number][];
}

const ALBUMS: DemoAlbum[] = [
  {
    artist: "Neon Arcade", title: "Afterhours Synth", year: 2024, genre: "Synthwave",
    songs: [["Midnight Telemetry", 214], ["Coin Slot Hearts", 187], ["Vector Boulevard", 243], ["Last Train, Low Light", 226]],
  },
  {
    artist: "Kairo & The Drift", title: "Glass Canopy", year: 2023, genre: "Chillout",
    songs: [["Emerald Echoes", 196], ["Moss and Mirrors", 211], ["Slow Rain Theory", 254]],
  },
  {
    artist: "Solstice Club", title: "Amber Waves", year: 2025, genre: "Indie Dance",
    songs: [["Golden Hour Horizon", 228], ["Windows Down", 201], ["Salt on the Stereo", 219], ["One More Sunset", 236]],
  },
  {
    artist: "Aether Wave", title: "Pelagic", year: 2022, genre: "Ambient",
    songs: [["Deep Current", 205], ["Lanternfish", 262], ["Pressure and Light", 288]],
  },
  {
    artist: "Marlowe Finch", title: "Paper Lanterns", year: 2024, genre: "Indie Folk",
    cover: ["#3b0a2a", "#be185d", "#fb923c", "LANTERNS", "#fde68a", "petals"],
    lyrics: [
      "Paper lanterns drifting down the river bend",
      "Every little flame a letter to a friend",
      "Hold the string until the wind decides",
      "We were only ever borrowing the light",
      "Sing it softly so the water carries on",
      "Paper lanterns, and then the night is gone",
    ],
    songs: [["Paper Lanterns", 198], ["Kitchen Radio", 176], ["The Long Way Home", 241], ["Letters I Kept", 209]],
  },
  {
    artist: "Velvet Circuit", title: "Low Orbit", year: 2025, genre: "Electronic",
    cover: ["#1e1b4b", "#4338ca", "#a21caf", "LOW ORBIT", "#c4b5fd", "orbit"],
    lyrics: [
      "Low orbit, engines humming in the dark",
      "Counting every city by its spark",
      "Gravity is only a suggestion now",
      "Tell the ground we'll find our way somehow",
      "Slow rotation, silver on the glass",
      "Low orbit, let the whole world pass",
    ],
    songs: [["Low Orbit", 232], ["Docking Sequence", 194], ["Soft Reentry", 257]],
  },
  {
    artist: "Hollow Pines", title: "Northern Static", year: 2021, genre: "Alternative",
    cover: ["#0f172a", "#334155", "#0f766e", "NORTHERN", "#e2e8f0", "peaks"],
    lyrics: [
      "Snow on the wires, static on the line",
      "Northern sky is keeping its own time",
      "Boots by the door and coffee going cold",
      "Every quiet road remembers being told",
      "Turn the dial until the voices clear",
      "Northern static, I can almost hear",
    ],
    songs: [["Northern Static", 221], ["Cabin Pressure", 184], ["Evergreen", 249], ["First Frost", 202]],
  },
  {
    artist: "Saffron Avenue", title: "Corner Store Soul", year: 2023, genre: "Soul",
    cover: ["#7f1d1d", "#ea580c", "#facc15", "CORNER STORE", "#fff7ed", "bars"],
    lyrics: [
      "Corner store is open, got the speaker by the door",
      "Everybody dancing on the checkered floor",
      "Two for a dollar and a smile for free",
      "Stay a little longer, sing along with me",
      "Clap on the two and let the horns come through",
      "Corner store soul, I saved a song for you",
    ],
    songs: [["Corner Store Soul", 207], ["Sunday Shoes", 192], ["Butter and Brass", 223]],
  },
];

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const albumPath = (album: DemoAlbum) => `demo/${slug(album.artist)}/${slug(album.title)}`;

const coverOf = (album: DemoAlbum) =>
  album.cover ? makeCoverSvg(...album.cover) : DEMO_TRACKS.find((t) => t.album === album.title)?.coverUrl ?? null;

/** Made-up songs, so every part of the Library can be tried in the web demo. */
export const DEMO_LIBRARY: LocalTrack[] = ALBUMS.flatMap((album, a) =>
  album.songs.map(([title, seconds], i) => ({
    path: `${albumPath(album)}/${i + 1}.flac`,
    title,
    artist: album.artist,
    album: album.title,
    albumArtist: album.artist,
    genre: album.genre,
    year: album.year,
    trackNumber: i + 1,
    durationMs: seconds * 1000,
    addedAt: 1_790_000_000 + ((a * 5) % ALBUMS.length) * 86_400 + i,
  }))
);

const byTitle = (...titles: string[]) =>
  titles.flatMap((title) => DEMO_LIBRARY.filter((t) => t.title === title)).map(toRef);

export const DEMO_PLAYLISTS: PlaylistFile = {
  favorites: byTitle("Midnight Telemetry", "Low Orbit", "Emerald Echoes", "Corner Store Soul", "First Frost"),
  playlists: [
    {
      id: "demo-night-drive", name: "Night Drive", createdAt: 1_790_000_000_000,
      tracks: byTitle("Vector Boulevard", "Low Orbit", "Midnight Telemetry", "Deep Current", "Last Train, Low Light", "Soft Reentry"),
    },
    {
      id: "demo-slow-morning", name: "Slow Morning", createdAt: 1_790_000_100_000,
      tracks: byTitle("Kitchen Radio", "Slow Rain Theory", "Evergreen", "Sunday Shoes", "Moss and Mirrors"),
    },
    {
      id: "demo-recently-added", name: "Recently added", createdAt: 1_789_000_000_000,
      tracks: [], rules: { ...NO_RULES, order: "added", limit: 25 },
    },
  ],
};

export function demoCover(track: LocalTrack): string | null {
  const album = ALBUMS.find((a) => track.path.startsWith(`${albumPath(a)}/`));
  return album ? coverOf(album) : null;
}

export function getDemoLibraryLyrics(title: string, artist: string): LyricsResult | null {
  const index = DEMO_LIBRARY.findIndex((t) => t.title === title && t.artist === artist);
  if (index < 0) return null;
  const album = ALBUMS.find((a) => a.title === DEMO_LIBRARY[index].album)!;
  const syncedLines =
    album.lyrics?.map((text, i) => ({ timeMs: 1_500 + i * 5_500, text })) ??
    DEMO_TRACKS.find((t) => t.album === album.title)?.lyrics ??
    [];
  return {
    id: 998_000 + index,
    trackName: title,
    artistName: artist,
    instrumental: false,
    syncedLines,
    plainLyrics: syncedLines.map((l) => l.text).join("\n"),
  };
}
