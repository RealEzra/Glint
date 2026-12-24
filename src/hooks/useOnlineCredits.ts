import { invoke } from "@tauri-apps/api/core";
import { useQuery } from "@tanstack/react-query";
import { request } from "@/lib/android/request";
import { findBpm } from "@/lib/credits/getSongBpm";
import { type Answer, type CreditedSong, findCredits, politely } from "@/lib/credits/musicbrainz";
import { getAndroidBridge, isMainWindow } from "@/lib/runtime";

/** Browsers can't say which app is asking, which MusicBrainz requires, so only the apps can look things up. */
export const canLookUpCredits = () => isMainWindow() || Boolean(getAndroidBridge()?.requestMusicBrainz);

const ask = politely((path) => {
  const bridge = getAndroidBridge();
  if (!bridge?.requestMusicBrainz) return invoke<Answer>("ask_musicbrainz", { path });
  return request<Answer>(
    "glint-musicbrainz",
    (id) => bridge.requestMusicBrainz!(id, path),
    ({ status, body }) => {
      if (!status) throw new Error("No connection.");
      return { status, body };
    }
  );
});

export function useOnlineCredits(song: CreditedSong) {
  return useQuery({
    queryKey: ["credits", song],
    queryFn: () => findCredits(song, ask),
    staleTime: Infinity,
    gcTime: Infinity,
    // Already tried again while MusicBrainz was busy
    retry: false,
  });
}

export function useOnlineBpm({ title, artist, album }: CreditedSong) {
  return useQuery({
    queryKey: ["bpm", title, artist, album],
    queryFn: () => findBpm({ title, artist, album }),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  });
}
