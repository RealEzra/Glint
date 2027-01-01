/** A made-up music server that answers like a real one with the Subsonic API. */
import { DEMO_TRACKS } from "@/lib/demo/demoData";
import { type DemoAlbum, demoAlbumPath, DEMO_LIBRARY, SERVER_ALBUMS, songsOf } from "@/lib/demo/demoLibrary";
import type { LocalTrack } from "@/lib/local/types";
import type { TrackDetails } from "@/lib/local/trackDetails";
import type { AlbumEntry, ArtistEntry, Child, PlaylistEntry } from "@/lib/server/subsonic";

export const DEMO_SERVER = { key: "de30", name: "Navidrome", address: "http://192.168.1.20:4533", username: "demo", lyrics: true };

const KEYS = ["C major", "A minor", "G major", "E minor", "D major", "F♯ minor", "B♭ major", "D minor"];
const ENGINEERS = ["Ada Quill", "Theo Marsh", "Imani Vale", "Jonas Reed"];

/** The same number for the same song each time. */
const numberOf = (text: string) => [...text].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 99_991, 7);

export function demoDetails(path: string): TrackDetails {
  const song = [...DEMO_LIBRARY, ...SERVER_ALBUMS.flatMap(songsOf)].find((t) => t.path === path);
  if (!song) throw new Error("This song isn't in the demo.");
  const n = numberOf(path);
  const bitrate = 840 + (n % 220);
  return {
    format: "FLAC",
    bitrate,
    sampleRate: n % 3 ? 44_100 : 96_000,
    bitDepth: n % 3 ? 16 : 24,
    channels: 2,
    size: Math.round((bitrate * song.durationMs) / 8),
    bpm: String(DEMO_TRACKS.find((t) => t.title === song.title)?.bpm ?? 82 + (n % 60)),
    key: KEYS[n % KEYS.length],
    genre: song.genre ?? null,
    year: song.year ?? null,
    label: "Glint Demo Records",
    isrc: null,
    copyright: null,
    encoder: "libFLAC 1.4.3",
    replayGain: `-${(5 + (n % 40) / 10).toFixed(1)} dB`,
    credits: [
      { role: "Written by", names: [song.artist] },
      { role: "Produced by", names: [ENGINEERS[n % 4], ENGINEERS[(n + 1) % 4]] },
      { role: "Mix engineer", names: [ENGINEERS[(n + 2) % 4]] },
    ],
  };
}

const toSong = (album: DemoAlbum, t: LocalTrack): Child => ({
  id: t.path, title: t.title, artist: t.artist, album: t.album, albumId: demoAlbumPath(album), artistId: album.artist, genre: t.genre, year: t.year,
  track: t.trackNumber, duration: t.durationMs / 1000, coverArt: demoAlbumPath(album), created: new Date(t.addedAt! * 1000).toISOString(),
  suffix: "flac", samplingRate: 44_100, bitDepth: 16, channelCount: 2,
});
const toAlbum = (album: DemoAlbum): AlbumEntry => ({
  id: demoAlbumPath(album), name: album.title, artist: album.artist, artistId: album.artist, year: album.year, songCount: album.songs.length, coverArt: demoAlbumPath(album),
});
const toArtist = (name: string): ArtistEntry => {
  const albums = SERVER_ALBUMS.filter((a) => a.artist === name);
  return { id: name, name, albumCount: albums.length, coverArt: demoAlbumPath(albums[0]) };
};
const albumSongs = (album: DemoAlbum) => songsOf(album).map((t) => toSong(album, t));
const ALL = SERVER_ALBUMS.flatMap(albumSongs);
const ARTISTS = [...new Set(SERVER_ALBUMS.map((a) => a.artist))].sort();
const PLAYLISTS: { id: string; name: string; songs: Child[] }[] = [
  { id: "dinner", name: "Dinner with Friends", songs: ALL.filter((_, i) => i % 3 === 0) },
  { id: "focus", name: "Deep Focus", songs: ALL.filter((s) => s.genre === "Ambient" || s.genre === "Classical") },
];
const toPlaylist = ({ id, name, songs }: (typeof PLAYLISTS)[number]): PlaylistEntry => ({ id, name, songCount: songs.length, coverArt: songs[0].coverArt });

function sorted(type: string): DemoAlbum[] {
  const albums = [...SERVER_ALBUMS];
  if (type === "alphabeticalByArtist") return albums.sort((a, b) => a.artist.localeCompare(b.artist));
  if (type === "byYear") return albums.sort((a, b) => b.year - a.year);
  return type === "newest" ? albums.reverse() : albums.sort((a, b) => a.title.localeCompare(b.title));
}

export function askDemoServer(method: string, params: Record<string, string>): unknown {
  const cut = <T>(items: T[], size: string, offset: string) => items.slice(Number(params[offset] ?? 0), Number(params[offset] ?? 0) + Number(params[size] ?? 20));
  const found = <T>(item: T | undefined): T => {
    if (!item) throw { kind: "missing", message: "The server doesn't have this anymore." };
    return item;
  };
  switch (method) {
    case "ping":
    case "scrobble":
      return {};
    case "getAlbumList2":
      return { albumList2: { album: cut(sorted(params.type), "size", "offset").map(toAlbum) } };
    case "search3": {
      const words = (params.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
      const has = (...texts: (string | undefined)[]) => words.every((w) => texts.join(" ").toLowerCase().includes(w));
      return {
        searchResult3: {
          song: cut(ALL.filter((s) => has(s.title, s.artist, s.album)), "songCount", "songOffset"),
          album: cut(SERVER_ALBUMS.filter((a) => has(a.title, a.artist)).map(toAlbum), "albumCount", "albumOffset"),
          artist: cut(ARTISTS.filter((a) => has(a)).map(toArtist), "artistCount", "artistOffset"),
        },
      };
    }
    case "getRandomSongs":
      return { randomSongs: { song: [...ALL].sort(() => Math.random() - 0.5) } };
    case "getArtists":
      return { artists: { index: [{ artist: ARTISTS.map(toArtist) }] } };
    case "getArtist": {
      const name = found(ARTISTS.find((a) => a === params.id));
      return { artist: { ...toArtist(name), album: SERVER_ALBUMS.filter((a) => a.artist === name).map(toAlbum) } };
    }
    case "getAlbum": {
      const album = found(SERVER_ALBUMS.find((a) => demoAlbumPath(a) === params.id));
      return { album: { ...toAlbum(album), song: albumSongs(album) } };
    }
    case "getPlaylists":
      return { playlists: { playlist: PLAYLISTS.map(toPlaylist) } };
    case "getPlaylist": {
      const playlist = found(PLAYLISTS.find((p) => p.id === params.id));
      return { playlist: { ...toPlaylist(playlist), entry: playlist.songs } };
    }
    case "getSong": {
      const { bpm, credits: _credits, ...details } = demoDetails(params.id);
      return { song: { ...found(ALL.find((s) => s.id === params.id)), bpm: Number(bpm), bitRate: details.bitrate, size: details.size } };
    }
    case "getLyricsBySongId":
      return { lyricsList: {} };
    default:
      throw { kind: "other", message: "The demo's server can't do this." };
  }
}
