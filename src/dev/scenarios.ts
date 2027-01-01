/** Made-up libraries and histories, to see Glint as someone else has it. Only ever used with test data or in the demo. */
import { mayChangeData } from "@/dev/sims/allowed";
import { devState } from "@/lib/dev/devState";
import type { ListeningRecord } from "@/lib/history/types";
import type { LocalTrack } from "@/lib/local/types";
import { keep } from "@/lib/keep";
import { isDemoMode } from "@/lib/runtime";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";

const DAY_MS = 86_400_000;

/** The same numbers each time, so the songs are the same after a restart. */
function dice(seed: number) {
  let at = seed;
  return () => ((at = (at * 16807) % 2147483647) - 1) / 2147483646;
}

const FIRST = ["Velvet", "Hollow", "Paper", "Silver", "Midnight", "Distant", "Golden", "Broken", "Quiet", "Electric", "Winter", "Crimson", "Salt", "Glass", "Wild", "Lunar", "Copper", "Gentle", "Northern", "Second"];
const SECOND = ["Harbor", "Signal", "Garden", "Lanterns", "Rivers", "Motel", "Static", "Orchard", "Parade", "Engine", "Cathedral", "Balloons", "Atlas", "Meadow", "Arcade", "Echo", "Tides", "Sparrow", "Theory", "Avenue"];
const GENRES = ["Indie", "Electronic", "Jazz", "Hip-Hop", "Classical", "Rock", "Folk", "Soul", "Ambient", "Metal"];
const SONGS_EACH = 10;
const ALBUMS_EACH = 4;
const FOLDER = "/made-up";
/** Whether there's no file to play. */
export const isMadeUp = (t: Pick<LocalTrack, "path">) => t.path.startsWith(`${FOLDER}/`);

/** These files don't exist, so the songs can be looked at and sorted but not heard. */
export function madeUpLibrary(count: number, now: number): LocalTrack[] {
  const random = dice(20270101);
  const pick = (list: readonly string[]) => list[Math.floor(random() * list.length)];
  const artists = Math.ceil(count / (SONGS_EACH * ALBUMS_EACH));
  const names = Array.from({ length: artists }, (_, i) => `${FIRST[i % FIRST.length]} ${SECOND[Math.floor(i / FIRST.length + i) % SECOND.length]}${i >= FIRST.length * SECOND.length ? ` ${Math.floor(i / (FIRST.length * SECOND.length)) + 1}` : ""}`);
  const thisYear = new Date(now).getFullYear();
  let album = "", year = 0, genre = "";
  return Array.from({ length: count }, (_, i): LocalTrack => {
    const artist = names[Math.floor(i / (SONGS_EACH * ALBUMS_EACH))];
    if (i % SONGS_EACH === 0) {
      album = `${pick(FIRST)} ${pick(SECOND)}`;
      year = thisYear - Math.floor(random() ** 2 * 60);
      genre = pick(GENRES);
    }
    return {
      path: `${FOLDER}/${i}.flac`, title: `${pick(FIRST)} ${pick(SECOND)}`, artist, album, albumArtist: artist, genre, year,
      durationMs: Math.round(120_000 + random() * 240_000), trackNumber: (i % SONGS_EACH) + 1, discNumber: 1,
      bpm: Math.round(70 + random() * 110), addedAt: Math.floor((now - random() * 5 * 365 * DAY_MS) / 1000), size: Math.round(2e7 + random() * 3e7),
    };
  });
}

/** Oldest first, with favorites that change over the years, as they do. */
export function madeUpHistory(songs: readonly LocalTrack[], years: number, now: number): ListeningRecord[] {
  const random = dice(19991231);
  const plays: ListeningRecord[] = [];
  if (songs.length === 0) return plays;
  const days = Math.round(years * 365);
  for (let day = days; day >= 0; day--) {
    if (random() < 0.12) continue;
    // Each season has a part of the library that's heard the most
    const season = Math.floor(day / 90) * 137;
    for (const hour of [8, 13, 20]) {
      if (random() > 0.6) continue;
      let at = new Date(now - day * DAY_MS).setHours(hour, Math.floor(random() * 50), Math.floor(random() * 60), 0);
      for (let n = 2 + Math.floor(random() * 6); n > 0; n--) {
        const song = songs[(season + Math.floor(random() ** 2.5 * songs.length)) % songs.length];
        const listenedMs = random() < 0.1 ? Math.round(song.durationMs * (0.35 + random() * 0.5)) : song.durationMs;
        if (at + listenedMs > now) break;
        plays.push({ trackId: song.path, name: song.title, artist: song.artist, album: song.album, genre: song.genre, year: song.year, bpm: song.bpm, source: "Local Files", durationMs: song.durationMs, listenedMs, playedAt: at });
        at += listenedMs + 1000;
      }
    }
  }
  return plays;
}

/** How many made-up songs are in the library. They aren't in its file, so they come back from here at each start. */
const KEY = "glint_dev_songs";
/** The last beginning with a made-up library that was filled. */
const FILLED_KEY = "glint_dev_filled";

let madeUp: LocalTrack[] = [];
let watching = false;

function showSongs(count: number) {
  madeUp = count > 0 ? madeUpLibrary(count, Date.now()) : [];
  const put = () => {
    const { tracks } = useLibraryStore.getState();
    const real = tracks.filter((t) => !isMadeUp(t));
    if (tracks.length !== real.length + madeUp.length) useLibraryStore.setState({ tracks: [...real, ...madeUp] });
  };
  put();
  if (watching) return;
  watching = true;
  // Glint looks for changed files now and then, and doesn't find these
  useLibraryStore.subscribe((s, before) => s.tracks !== before.tracks && put());
}

function changeable() {
  if (!mayChangeData()) throw new Error("This changes what's saved. Switch to test data in Data first.");
}

export function fillLibrary(count: number) {
  changeable();
  keep(KEY, count > 0 ? String(count) : null);
  showSongs(count);
}

export async function fillHistory(years: number) {
  changeable();
  const { tracks } = useLibraryStore.getState();
  const songs = tracks.length > 0 ? tracks : madeUpLibrary(600, Date.now());
  const { clearStats, importPlays } = useExtrasStore.getState();
  await clearStats();
  await importPlays(madeUpHistory(songs, years, Date.now()), () => {});
}

/** As if Glint was just installed, without a restart. Folders stay, and looking for music again brings them back. */
export async function emptyEverything() {
  changeable();
  fillLibrary(0);
  useLibraryStore.setState({ tracks: [], hiddenTracks: [], favorites: [], playlists: [], ratings: [] });
  await useExtrasStore.getState().clearStats();
}

/** At each start: the made-up songs come back, and test data that begins with a made-up library gets one. */
export async function restoreScenario() {
  if (!devState().testData || isDemoMode()) return;
  const count = Number(localStorage.getItem(KEY)) || 0;
  if (count > 0) showSongs(count);
  const { reset } = devState();
  if (reset?.from !== "library" || localStorage.getItem(FILLED_KEY) === String(reset.id)) return;
  fillLibrary(1200);
  await fillHistory(4);
  keep(FILLED_KEY, String(reset.id));
}
