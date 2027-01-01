import { useEffect, useState } from "react";
import { coverReady } from "@/lib/coverReady";
import { loadSharpCover } from "@/lib/local/covers";
import { isAndroidRuntime } from "@/lib/runtime";
import { fullCover } from "@/lib/smallCover";
import { largeSpotifyCover } from "@/lib/spotifyCover";
import { type CompanionTrack, usePlayerStore } from "@/store/playerStore";

/** A larger version of the usual cover, or null when there is none. */
export async function findSharpCover(uid: string | undefined, coverUrl: string): Promise<string | null> {
  const song = usePlayerStore.getState().localPlaying();
  if (!song) return fullCover(coverUrl) ?? largeSpotifyCover(coverUrl);
  // Android only gives out one size
  return song.path === uid && !isAndroidRuntime() ? loadSharpCover(song) : null;
}

/** The cover for large players. It starts as the usual one, and a sharper one replaces it once it can be drawn. */
export function useSharpCover(track: CompanionTrack | null): string | null {
  const uid = track?.queueUid;
  const coverUrl = track?.coverUrl ?? null;
  const [sharp, setSharp] = useState<{ of: string; url: string } | null>(null);

  useEffect(() => {
    if (!coverUrl) return;
    let current = true;
    void findSharpCover(uid, coverUrl).then(async (url) => {
      if (url && url !== coverUrl && (await coverReady(url)) && current) setSharp({ of: coverUrl, url });
    });
    return () => {
      current = false;
    };
  }, [uid, coverUrl]);

  return sharp && sharp.of === coverUrl ? sharp.url : coverUrl;
}
