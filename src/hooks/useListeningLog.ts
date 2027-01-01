import { useEffect } from "react";
import { getCachedBpm } from "@/lib/credits/bpmCache";
import { PlayMeter } from "@/lib/history/playMeter";
import type { ListeningRecord } from "@/lib/history/types";
import type { LocalTrack } from "@/lib/local/types";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";
import { reportServerPlay } from "@/store/serverStore";
import { scrobbleNowPlaying, scrobblePlay, startScrobbling } from "@/store/scrobbleStore";

const IGNORED_SOURCES = new Set(["Waiting for media...", "Listening for OS Media...", "Browser Preview"]);

function cleanSource(label: string | undefined): string | undefined {
  const trimmed = label?.trim();
  if (!trimmed || IGNORED_SOURCES.has(trimmed)) return undefined;
  return trimmed;
}

function extractFormat(path: string | undefined): string | undefined {
  if (!path) return undefined;
  const trimmed = path.trim();
  if (!trimmed || /^(?:server:|https?:|spotify:|content:)/i.test(trimmed)) return undefined;
  const clean = trimmed.split(/[?#]/, 1)[0];
  const lastSep = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  const base = lastSep >= 0 ? clean.slice(lastSep + 1) : clean;
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return undefined;
  const ext = base.slice(dot + 1);
  if (!/^[a-z0-9]{1,5}$/i.test(ext)) return undefined;
  return ext.toUpperCase();
}

function findLocalTrack(song: CompanionTrack): LocalTrack | undefined {
  const tracks = useLibraryStore.getState().tracks;
  if (tracks.length === 0) return undefined;
  if (song.queueUid) {
    const byPath = tracks.find((t) => t.path === song.queueUid);
    if (byPath) return byPath;
  }
  const title = song.title.trim().toLowerCase();
  const artist = song.artist.trim().toLowerCase();
  return tracks.find((t) => t.title.trim().toLowerCase() === title && t.artist.trim().toLowerCase() === artist);
}

function lookupTrackMeta(song: CompanionTrack): {
  genre?: string;
  year?: number;
  bpm?: number;
  key?: string;
  format?: string;
} {
  const local = findLocalTrack(song);
  let genre = local?.genre?.trim() || undefined;
  if (!genre && local) {
    const title = song.title.trim().toLowerCase();
    const artist = song.artist.trim().toLowerCase();
    const withGenre = useLibraryStore
      .getState()
      .tracks.find(
        (t) => t.title.trim().toLowerCase() === title && t.artist.trim().toLowerCase() === artist && Boolean(t.genre?.trim())
      );
    genre = withGenre?.genre?.trim() || undefined;
  }

  const rawYear = local?.year;
  const year =
    typeof rawYear === "number" && Number.isFinite(rawYear) && rawYear >= 1900 && rawYear <= 2100
      ? Math.round(rawYear)
      : undefined;

  const cached = getCachedBpm(song.title, song.artist);
  const rawBpm = local?.bpm ?? cached?.bpm;
  const bpm = typeof rawBpm === "number" && Number.isFinite(rawBpm) && rawBpm > 0 ? Math.round(rawBpm) : undefined;
  const key = local?.key?.trim() || cached?.key?.trim() || undefined;

  const formatPath = local ? (!local.onServer ? local.path : undefined) : song.queueUid;
  const format = extractFormat(formatPath);

  return {
    ...(genre && { genre }),
    ...(year !== undefined && { year }),
    ...(bpm !== undefined && { bpm }),
    ...(key && { key }),
    ...(format && { format }),
  };
}

/** Adds what's playing to the listening history, and to ListenBrainz and the music server when they're set up for it. */
export function useListeningLog() {
  useEffect(() => {
    void useExtrasStore.getState().loadHistory();
    const stopScrobbling = startScrobbling();

    // The song each running play belongs to. By the time a play is saved, the next song may have started.
    let songs: Array<{ song: CompanionTrack; source?: string }> = [];
    const meter = new PlayMeter(({ trackId, startedAt, listenedMs }) => {
      const entry = songs.find((s) => s.song.id === trackId);
      if (!entry) return;
      const { song, source } = entry;
      const album = song.album?.trim() || undefined;
      const meta = lookupTrackMeta(song);
      const record: ListeningRecord = {
        trackId,
        name: song.title,
        artist: song.artist,
        ...(album && { album }),
        albumArt: song.coverUrl ?? undefined,
        ...(source && { source }),
        ...meta,
        durationMs: song.durationMs,
        listenedMs,
        playedAt: startedAt,
      };
      useExtrasStore.getState().recordPlay(record);
      scrobblePlay(song, startedAt, listenedMs);
      reportServerPlay(song, startedAt, listenedMs);
    });

    const look = () => {
      const { track, isPlaying, progressMs, sourceLabel } = usePlayerStore.getState();
      const source = cleanSource(sourceLabel);
      // Keep this song and the one before it
      if (track && (track !== songs[0]?.song || source !== songs[0]?.source)) {
        songs = [{ song: track, source }, ...songs.filter((s) => s.song.id !== track.id)].slice(0, 2);
      }
      meter.look(
        { trackId: track?.id ?? null, isPlaying: Boolean(track) && isPlaying, positionMs: progressMs, durationMs: track?.durationMs ?? 0 },
        Date.now()
      );
      scrobbleNowPlaying(track, isPlaying);
    };
    look();
    const stop = usePlayerStore.subscribe(look);
    const timer = window.setInterval(look, 1000);
    return () => {
      stop();
      window.clearInterval(timer);
      meter.flush();
      stopScrobbling();
    };
  }, []);
}
