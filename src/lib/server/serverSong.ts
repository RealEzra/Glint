import type { LocalTrack } from "@/lib/local/types";

/** A song on a music server. Its ID there can be anything, and the key says which server it is. */
export interface ServerSongId {
  server: string;
  id: string;
}

const PATTERN = /^server:([0-9a-f]+):(.+)$/;

/** What server songs have instead of a file's path. Files never look like this, because their paths are complete. */
export const serverPath = (server: string, id: string) => `server:${server}:${encodeURIComponent(id)}`;

export function readServerPath(path: string | null | undefined): ServerSongId | null {
  const found = path ? PATTERN.exec(path) : null;
  if (!found) return null;
  try {
    return { server: found[1], id: decodeURIComponent(found[2]) };
  } catch {
    return null;
  }
}

export const isServerPath = (path: string | null | undefined) => readServerPath(path) !== null;

/** Whether a saved song is on the server that's connected now. */
export const isOnServer = (path: string, server: string | null | undefined) => Boolean(server) && readServerPath(path)?.server === server;

/** Enough of a server song to find its cover. */
export const coverOnly = (path: string): LocalTrack => ({ path, title: "", artist: "", album: "", durationMs: 0 });
