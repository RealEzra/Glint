import { useEffect } from "react";
import { PlayMeter } from "@/lib/history/playMeter";
import type { ListeningRecord } from "@/lib/history/types";
import { useExtrasStore } from "@/store/extrasStore";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";
import { scrobbleNowPlaying, scrobblePlay, startScrobbling } from "@/store/scrobbleStore";

/** Adds what's playing to the listening history, and to ListenBrainz when that's connected. */
export function useListeningLog() {
  useEffect(() => {
    void useExtrasStore.getState().loadHistory();
    const stopScrobbling = startScrobbling();

    // The song each running play belongs to. By the time a play is saved, the next song may have started.
    let songs: CompanionTrack[] = [];
    const meter = new PlayMeter(({ trackId, startedAt, listenedMs }) => {
      const song = songs.find((s) => s.id === trackId);
      if (!song) return;
      const record: ListeningRecord = {
        trackId,
        name: song.title,
        artist: song.artist,
        albumArt: song.coverUrl ?? undefined,
        durationMs: song.durationMs,
        listenedMs,
        playedAt: startedAt,
      };
      useExtrasStore.getState().recordPlay(record);
      scrobblePlay(song, startedAt, listenedMs);
    });

    const look = () => {
      const { track, isPlaying, progressMs } = usePlayerStore.getState();
      // Keep this song and the one before it
      if (track && track !== songs[0]) songs = [track, ...songs.filter((s) => s.id !== track.id)].slice(0, 2);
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
