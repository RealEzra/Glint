import { invoke } from "@tauri-apps/api/core";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";

export interface DiscordSong {
  title: string;
  artist: string;
  album: string;
  coverUrl: string | null;
  startedAt: number | null;
  endsAt: number | null;
}

interface Playing {
  track: Pick<CompanionTrack, "title" | "artist" | "album" | "coverUrl" | "durationMs"> | null;
  isPlaying: boolean;
  progressMs: number;
  speed?: number;
}

/** Null while nothing plays, since a paused song isn't being listened to. */
export function discordSong({ track, isPlaying, progressMs, speed = 1 }: Playing, now: number): DiscordSong | null {
  if (!track?.title.trim() || !isPlaying) return null;
  const { title, artist, album, coverUrl, durationMs } = track;
  const startedAt = Math.round(now - progressMs / speed);
  return {
    title,
    artist: /^unknown artist$/i.test(artist.trim()) ? "" : artist,
    album,
    // Covers from files are too big to pass along, and Discord couldn't load them
    coverUrl: coverUrl?.startsWith("https://") ? coverUrl : null,
    ...(durationMs > 0 ? { startedAt, endsAt: Math.round(startedAt + durationMs / speed) } : { startedAt: null, endsAt: null }),
  };
}

/** Players report the position a little early or late, which isn't worth an update. */
const DRIFT_MS = 3000;

export function sameStatus(a: DiscordSong | null, b: DiscordSong | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.title === b.title && a.artist === b.artist && a.album === b.album && a.coverUrl === b.coverUrl &&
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
  const current = () => discordSong(usePlayerStore.getState(), Date.now());
  const look = () => {
    if (timer !== undefined || sameStatus(current(), shown)) return;
    timer = window.setTimeout(() => {
      timer = undefined;
      const song = current();
      if (!sameStatus(song, shown)) send(song);
    }, SETTLE_MS);
  };
  look();
  const stop = usePlayerStore.subscribe(look);
  return () => {
    stop();
    window.clearTimeout(timer);
    send(null);
  };
}
