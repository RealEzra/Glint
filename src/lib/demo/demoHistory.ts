import { DEMO_TRACKS } from "@/lib/demo/demoData";
import { DEMO_LIBRARY, demoCover } from "@/lib/demo/demoLibrary";
import type { ListeningRecord } from "@/lib/history/types";
import type { StreamSession } from "@/lib/stream/session";

const DAY_MS = 86_400_000;
const DAYS = 120;
/** This many days ago, the evening was streamed. */
const STREAM_DAY = 2;
const STREAM_SONGS = 12;
/** Albums that nobody played yet, for the crate to dig through. */
const UNPLAYED = ["Paper Lanterns", "Pelagic", "Corner Store Soul"];

/** Hardly ever played, or there would be nothing to ask about who was played more. */
const RARE = ["Velvet Circuit", "Solstice Club"];
const RARELY = 0.18;

const at = (now: number, daysAgo: number, hour: number, minute = 0) => new Date(now - daysAgo * DAY_MS).setHours(hour, minute, 0, 0);

/** Months of made-up listening, the same for everyone: a few songs in a row, one to three times a day, with some favorites. */
export function buildDemoHistory(now = Date.now()): ListeningRecord[] {
  let seed = 20260;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const songs = DEMO_LIBRARY.filter((song) => !UNPLAYED.includes(song.album)).map((song) => ({ song, cover: demoCover(song), id: DEMO_TRACKS.find((t) => t.title === song.title)?.id ?? song.path }));
  // Each song comes up more often the earlier it is in this order
  const order = songs.map((s) => ({ s, rank: random() })).sort((a, b) => a.rank - b.rank).map(({ s }) => s);
  const plays: ListeningRecord[] = [];

  const listen = (startedAt: number, count: number) => {
    let playedAt = startedAt;
    for (let i = 0; i < count; i++) {
      let pick = order[Math.floor(random() ** 1.7 * order.length)];
      if (RARE.includes(pick.song.artist) && random() > RARELY) pick = order[Math.floor(random() ** 1.7 * order.length)];
      const { song, cover, id } = pick;
      if (playedAt + song.durationMs > now) return;
      const listenedMs = random() < 0.12 ? Math.round(song.durationMs * (0.4 + random() * 0.4)) : song.durationMs;
      plays.push({ trackId: id, name: song.title, artist: song.artist, albumArt: cover ?? undefined, durationMs: song.durationMs, listenedMs, playedAt });
      playedAt += listenedMs + 1000;
    }
  };

  for (let day = DAYS; day >= 0; day--) {
    if (day === STREAM_DAY) {
      listen(at(now, day, 19, 5), STREAM_SONGS);
      continue;
    }
    if (day > 0 && random() < 0.1) continue;
    for (const hour of [8, 13, 20]) if (random() < 0.62) listen(at(now, day, hour, Math.floor(random() * 50)), 2 + Math.floor(random() * 5));
  }
  // A long evening from before all that, to play again
  listen(at(now, DAYS + 9, 19, 40), 16);
  return plays.sort((a, b) => b.playedAt - a.playedAt);
}

/** A stream to show the list of songs with. */
export const demoSessions = (now = Date.now()): StreamSession[] => [{ startedAt: at(now, STREAM_DAY, 19), endedAt: at(now, STREAM_DAY, 21, 30) }];
