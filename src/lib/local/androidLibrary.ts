import type { LocalTrack } from "@/lib/local/types";
import { getAndroidBridge } from "@/lib/runtime";

const TIMEOUT_MS = 30_000;

let nextRequest = 1;

/** Android answers slow requests with an event, so the page never waits on the bridge. */
function request<T>(event: string, start: (id: number) => void, read: (detail: any) => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = nextRequest++;
    const finish = () => {
      window.removeEventListener(event, onEvent);
      window.clearTimeout(timer);
    };
    const onEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.id !== id) return;
      finish();
      try {
        resolve(read(detail));
      } catch (err) {
        reject(err);
      }
    };
    const timer = window.setTimeout(() => {
      finish();
      reject(new Error("Android took too long to answer."));
    }, TIMEOUT_MS);
    window.addEventListener(event, onEvent);
    start(id);
  });
}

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
