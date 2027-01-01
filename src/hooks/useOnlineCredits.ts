import { invoke } from "@tauri-apps/api/core";
import { useQuery } from "@tanstack/react-query";
import { request } from "@/lib/android/request";
import { getCachedBpm, setCachedBpm } from "@/lib/credits/bpmCache";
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
    // Closing Credits or going to the next song stops what isn't needed anymore
    queryFn: ({ signal }) => findCredits(song, (path) => ask(path, signal)),
    staleTime: Infinity,
    gcTime: Infinity,
    // Already tried again while MusicBrainz was busy
    retry: false,
  });
}

export function useOnlineBpm({ title, artist, album }: CreditedSong) {
  const cached = getCachedBpm(title, artist);
  const cachedResult =
    cached && cached.url && (cached.bpm || cached.key)
      ? {
          title,
          artist,
          album,
          bpm: cached.bpm ?? null,
          key: cached.key ?? null,
          url: cached.url,
        }
      : undefined;

  return useQuery({
    queryKey: ["bpm", title, artist, album],
    queryFn: async () => {
      const hit = getCachedBpm(title, artist);
      if (hit && hit.url && (hit.bpm || hit.key)) {
        return {
          title,
          artist,
          album,
          bpm: hit.bpm ?? null,
          key: hit.key ?? null,
          url: hit.url,
        };
      }
      try {
        const result = await findBpm({ title, artist, album });
        if (result && (result.bpm || result.key)) {
          setCachedBpm(title, artist, { bpm: result.bpm, key: result.key, url: result.url });
        }
        return result;
      } catch (err) {
        if (hit && (hit.bpm || hit.key)) {
          return {
            title,
            artist,
            album,
            bpm: hit.bpm ?? null,
            key: hit.key ?? null,
            url: hit.url ?? "https://getsongbpm.com/",
          };
        }
        throw err;
      }
    },
    initialData: cachedResult,
    initialDataUpdatedAt: cached?.updatedAt,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  });
}
