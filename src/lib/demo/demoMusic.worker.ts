import { composeSong, type SongPlan } from "./demoMusic";

// Away from the page, which would stop moving for a moment
self.onmessage = ({ data: { id, plan } }: MessageEvent<{ id: number; plan: SongPlan }>) => {
  const wav = composeSong(plan);
  (self as unknown as { postMessage(message: unknown, transfer: Transferable[]): void }).postMessage({ id, wav }, [wav]);
};
