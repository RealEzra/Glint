import { DEMO_TRACKS, makeCoverSvg, type CoverMotif } from "@/lib/demo/demoData";
import { demoTempo } from "@/lib/foryou/demoTempo";
import { toRef, type PlaylistFile } from "@/lib/local/playlists";
import { NO_RULES } from "@/lib/local/smartPlaylists";
import type { LocalTrack } from "@/lib/local/types";
import { readServerPath } from "@/lib/server/serverSong";
import type { LyricsResult } from "@/lib/lyrics/lrclib";

export interface DemoAlbum {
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
  {
    artist: "青いラジオ", title: "夜の海", year: 2024, genre: "City Pop",
    cover: ["#0c1445", "#1d4ed8", "#db2777", "BLUE RADIO", "#fbcfe8", "waves"],
    lyrics: ["夜の海に灯りがひとつ", "君の声が波にとける", "古いラジオをつけたまま", "朝が来るのを待っている", "遠い町の歌が聞こえる", "また明日ここで会おう"],
    songs: [["夜の海", 231], ["古いラジオ", 208], ["また明日", 219]],
  },
];

/** What the demo's translation server knows. */
export const DEMO_TRANSLATIONS: Record<string, string> = {
  "夜の海に灯りがひとつ": "A single light on the sea at night",
  "君の声が波にとける": "Your voice melts into the waves",
  "古いラジオをつけたまま": "With the old radio still playing",
  "朝が来るのを待っている": "I'm waiting for the morning to come",
  "遠い町の歌が聞こえる": "I can hear a song from a faraway town",
  "また明日ここで会おう": "Let's meet here again tomorrow",
  "Guten Morgen": "Good morning",
};

/** The albums on the demo's music server. */
export const SERVER_ALBUMS: DemoAlbum[] = [
  {
    artist: "Juniper Lane", title: "Porch Light Season", year: 2024, genre: "Indie Folk",
    cover: ["#1c2b12", "#4d7c0f", "#ca8a04", "PORCH LIGHT", "#fef08a", "sun"],
    lyrics: ["Porch light humming, moths around the flame", "You left the door open, I called out your name", "Summer in the floorboards, dust along the sill", "The road goes quiet but the crickets never will", "Pull up a chair and let the evening stay", "Porch light season, don't you fade away"],
    songs: [["Porch Light Season", 214], ["Gravel and Honey", 197], ["Tin Roof Rain", 238], ["Slow to Leave", 226]],
  },
  {
    artist: "Mirela Costa", title: "Doze Janelas", year: 2023, genre: "Bossa Nova",
    cover: ["#0f3d3e", "#0d9488", "#f59e0b", "JANELAS", "#fde68a", "leaves"],
    songs: [["Doze Janelas", 203], ["Café at Noon", 188], ["Half a Samba", 211]],
  },
  {
    artist: "Orchard & Wire", title: "Quiet Machines", year: 2022, genre: "Ambient",
    cover: ["#111827", "#374151", "#7c3aed", "QUIET", "#ddd6fe", "rings"],
    songs: [["Quiet Machines", 312], ["Night Shift Garden", 284], ["Copper Sleep", 341]],
  },
  {
    artist: "The Late Commute", title: "Platform Nine", year: 2025, genre: "Jazz",
    cover: ["#3f1d0b", "#9a3412", "#1e3a8a", "PLATFORM 9", "#fed7aa", "road"],
    songs: [["Platform Nine", 267], ["Umbrella Weather", 245], ["Last Coffee", 232], ["Newsstand Blues", 254]],
  },
  {
    artist: "Elio Marchetti", title: "Nocturnes for a Small Room", year: 2021, genre: "Classical",
    cover: ["#1f1023", "#701a75", "#0f172a", "NOCTURNES", "#f5d0fe", "orbit"],
    songs: [["Nocturne in Blue", 276], ["Nocturne for Rain", 301], ["Nocturne, Unfinished", 188]],
  },
];

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-");
export const demoAlbumPath = (album: DemoAlbum) => `demo/${slug(album.artist)}/${slug(album.title)}`;

const coverOf = (album: DemoAlbum) =>
  album.cover ? makeCoverSvg(...album.cover) : DEMO_TRACKS.find((t) => t.album === album.title)?.coverUrl ?? null;

/** The songs of an album. `order` is when it was added, compared with the others. */
export const songsOf = (album: DemoAlbum, order = 0): LocalTrack[] =>
  album.songs.map(([title, seconds], i) => ({
    path: `${demoAlbumPath(album)}/${i + 1}.flac`,
    title,
    artist: album.artist,
    album: album.title,
    albumArtist: album.artist,
    genre: album.genre,
    year: album.year,
    trackNumber: i + 1,
    durationMs: seconds * 1000,
    addedAt: 1_790_000_000 + ((order * 5) % ALBUMS.length) * 86_400 + i,
  }));

/** Made-up songs, so every part of the Library can be tried in the web demo. */
export const DEMO_LIBRARY: LocalTrack[] = ALBUMS.flatMap(songsOf).map((t) => ({ ...t, ...demoTempo(t) }));
/** What the demo opens with: the best-known songs first. */
export const DEMO_QUEUE: LocalTrack[] = [
  ...DEMO_TRACKS.flatMap(({ title }) => DEMO_LIBRARY.filter((t) => t.title === title)),
  ...DEMO_LIBRARY.filter((t) => !DEMO_TRACKS.some(({ title }) => title === t.title)),
];
export const DEMO_SERVER_LIBRARY: LocalTrack[] = SERVER_ALBUMS.flatMap(songsOf);
const EVERY_ALBUM = [...ALBUMS, ...SERVER_ALBUMS];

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
  const place = track.onServer?.coverId ?? readServerPath(track.path)?.id ?? track.path;
  const album = EVERY_ALBUM.find((a) => place === demoAlbumPath(a) || place.startsWith(`${demoAlbumPath(a)}/`));
  return album ? coverOf(album) : null;
}

export function getDemoLibraryLyrics(title: string, artist: string): LyricsResult | null {
  const index = EVERY_ALBUM.findIndex((a) => a.artist === artist && a.songs.some(([name]) => name === title));
  if (index < 0) return null;
  const album = EVERY_ALBUM[index];
  const syncedLines =
    album.lyrics?.map((text, i) => ({ timeMs: 1_500 + i * 5_500, text })) ??
    DEMO_TRACKS.find((t) => t.album === album.title)?.lyrics ??
    [];
  if (syncedLines.length === 0) return null;
  return {
    id: 998_000 + index,
    trackName: title,
    artistName: artist,
    instrumental: false,
    syncedLines,
    plainLyrics: syncedLines.map((l) => l.text).join("\n"),
  };
}
