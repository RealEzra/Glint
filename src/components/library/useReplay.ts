import { useTrackFinder } from "@/components/library/useLibrary";
import { canPlayLocal, isDemoMode, openExternalUrl } from "@/lib/runtime";
import { DEMO_TRACKS } from "@/lib/demo/demoData";
import { usePlayerStore } from "@/store/playerStore";

interface PlayedSong {
  trackId: string;
  name: string;
  artist: string;
  durationMs: number;
}

const SPOTIFY_URI = /^spotify:track:\w+$/;

/** How to play a song from the listening history again. Songs Glint can't start itself open as a Spotify search. */
export function useReplay(): (song: PlayedSong) => { plays: boolean; run: () => void } {
  const finder = useTrackFinder();
  const playLocalTracks = usePlayerStore((s) => s.playLocalTracks);
  const playTrackUri = usePlayerStore((s) => s.playTrackUri);
  const soloistConnected = usePlayerStore((s) => s.soloistStatus === "connected");
  return (song) => {
    const saved = canPlayLocal() ? finder.findSong(song.name, song.artist, song.durationMs) : null;
    if (saved && !saved.missing) return { plays: true, run: () => void playLocalTracks([saved]) };
    if (SPOTIFY_URI.test(song.trackId) && soloistConnected) return { plays: true, run: () => playTrackUri(song.trackId) };
    const demoUri = isDemoMode() ? DEMO_TRACKS.find((t) => t.id === song.trackId)?.uri : undefined;
    if (demoUri) return { plays: true, run: () => playTrackUri(demoUri) };
    return {
      plays: false,
      run: () => void openExternalUrl(`https://open.spotify.com/search/${encodeURIComponent(`${song.name} ${song.artist}`)}`),
    };
  };
}
