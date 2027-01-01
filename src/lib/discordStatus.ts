import { mayReach, subscribeSimulations } from "@/lib/dev/simulating";
import { invoke } from "@/lib/ipc";
import { discordJamUrl, useJamStore } from "@/store/jamStore";
import { appCounts, useExtrasStore } from "@/store/extrasStore";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";

export interface DiscordSong {
  title: string;
  artist: string;
  album: string;
  coverUrl: string | null;
  startedAt: number | null;
  endsAt: number | null;
  /** Shows a button to join the Jam, for anyone who sees the profile. */
  jamUrl?: string | null;
}

interface Playing {
  track: Pick<CompanionTrack, "title" | "artist" | "album" | "coverUrl" | "durationMs"> | null;
  isPlaying: boolean;
  progressMs: number;
  /** When it was there. */
  progressUpdatedAt?: number;
  speed?: number;
}

/** Null while nothing plays, since a paused song isn't being listened to. */
export function discordSong({ track, isPlaying, progressMs, progressUpdatedAt, speed: speedNow = 1 }: Playing, now: number, jamUrl: string | null = null): DiscordSong | null {
  // That slow is only for a moment, such as a tape that stops
  const speed = speedNow < 0.25 ? 1 : speedNow;
  if (!track?.title.trim() || !isPlaying) return null;
  const { title, artist, album, coverUrl, durationMs } = track;
  const startedAt = Math.round((progressUpdatedAt ?? now) - progressMs / speed);
  return {
    title,
    artist: /^unknown artist$/i.test(artist.trim()) ? "" : artist,
    album,
    // Covers from files are too big to pass along, and Discord couldn't load them
    coverUrl: coverUrl?.startsWith("https://") ? coverUrl : null,
    ...(durationMs > 0 ? { startedAt, endsAt: Math.round(startedAt + durationMs / speed) } : { startedAt: null, endsAt: null }),
    ...(jamUrl && { jamUrl }),
  };
}

/** Players report the position a little early or late, which isn't worth an update. */
const DRIFT_MS = 3000;

export function sameStatus(a: DiscordSong | null, b: DiscordSong | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.title === b.title && a.artist === b.artist && a.album === b.album && a.coverUrl === b.coverUrl && a.jamUrl === b.jamUrl &&
    Math.abs((a.startedAt ?? 0) - (b.startedAt ?? 0)) < DRIFT_MS && Math.abs((a.endsAt ?? 0) - (b.endsAt ?? 0)) < DRIFT_MS
  );
}

/** A song's details arrive one by one, and players stop for a moment between songs. */
const SETTLE_MS = 1500;

/** Keeps the Discord status up to date until it's stopped. */
export function startDiscordStatus(): () => void {
  let shown: DiscordSong | null = null;
  let timer: number | undefined;
  const send = (song: DiscordSong | null) => {
    shown = song;
    invoke("set_discord_status", { song }).catch((e) => console.warn("Discord status:", e));
  };
  const current = () => {
    const playing = usePlayerStore.getState();
    return appCounts(playing.sourceLabel) && mayReach("discord") ? discordSong(playing, Date.now(), discordJamUrl(useJamStore.getState())) : null;
  };
  const look = () => {
    if (timer !== undefined || sameStatus(current(), shown)) return;
    timer = window.setTimeout(() => {
      timer = undefined;
      const song = current();
      if (!sameStatus(song, shown)) send(song);
    }, SETTLE_MS);
  };
  look();
  const stops = [usePlayerStore.subscribe(look), useJamStore.subscribe(look), useExtrasStore.subscribe((s, old) => s.ignoredApps !== old.ignoredApps && look()), subscribeSimulations(look)];
  return () => {
    for (const stop of stops) stop();
    window.clearTimeout(timer);
    send(null);
  };
}
