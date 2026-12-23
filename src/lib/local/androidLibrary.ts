import { request } from "@/lib/android/request";
import type { LocalTrack } from "@/lib/local/types";
import { getAndroidBridge } from "@/lib/runtime";

/** Every song Android knows about. Long lists arrive in batches. */
export async function readAndroidLibrary(includeShort: boolean): Promise<LocalTrack[]> {
  const bridge = getAndroidBridge();
  if (!bridge?.requestLocalLibrary) return [];
  return request(
    "glint-local-library",
    (id) => bridge.requestLocalLibrary!(id, includeShort),
    ({ batches, error }: { batches: number; error?: string }) => {
      if (error) throw new Error(error);
      const tracks: LocalTrack[] = [];
      for (let i = 0; i < batches; i++) {
        tracks.push(...(JSON.parse(bridge.readLocalLibraryBatch!(i)) as LocalTrack[]));
      }
      return tracks;
    }
  );
}

export function requestAndroidCover(mediaId: number): Promise<string | null> {
  const bridge = getAndroidBridge();
  if (!bridge?.requestLocalCover) return Promise.resolve(null);
  return request(
    "glint-local-cover",
    (id) => bridge.requestLocalCover!(id, mediaId),
    (detail: { url?: string }) => detail.url || null
  );
}
