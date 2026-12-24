import { version as appVersion } from "../../../package.json";

const API = "https://api.listenbrainz.org/1";
const TIMEOUT_MS = 20_000;

/** One play, in the shape ListenBrainz takes. */
export interface Listen {
  /** In seconds. */
  listened_at: number;
  track_metadata: {
    artist_name: string;
    track_name: string;
    release_name?: string;
    additional_info: Record<string, string | number>;
  };
}

export interface PlayedSong {
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  uri?: string;
}

/** ListenBrainz's own rule: half the song or 4 minutes, whichever comes first. */
export function countsAsListen(listenedMs: number, durationMs: number): boolean {
  const limit = 4 * 60_000;
  return listenedMs >= (durationMs > 0 ? Math.min(durationMs / 2, limit) : limit);
}

/** Null when the song has no title or artist, which ListenBrainz needs. */
export function toListen({ title, artist, album, durationMs, uri }: PlayedSong, startedAt: number): Listen | null {
  const [track_name, artist_name, release_name] = [title, artist, album].map((text) => text.trim());
  if (!track_name || !artist_name || /^unknown artist$/i.test(artist_name)) return null;
  const spotifyId = uri?.match(/^spotify:track:([A-Za-z0-9]+)$/)?.[1];
  return {
    listened_at: Math.floor(startedAt / 1000),
    track_metadata: {
      artist_name,
      track_name,
      ...(release_name ? { release_name } : {}),
      additional_info: {
        submission_client: "Glint",
        submission_client_version: appVersion,
        ...(durationMs > 0 ? { duration_ms: Math.round(durationMs) } : {}),
        ...(spotifyId ? { music_service: "spotify.com", spotify_id: `https://open.spotify.com/track/${spotifyId}` } : {}),
      },
    },
  };
}

const headers = (token: string) => ({ Authorization: `Token ${token}`, "Content-Type": "application/json" });

/** The account a token belongs to, or null when ListenBrainz doesn't know it. */
export async function findAccount(token: string): Promise<string | null> {
  const res = await fetch(`${API}/validate-token`, { headers: headers(token), signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`ListenBrainz answered with an error (${res.status}).`);
  const answer = (await res.json()) as { valid?: boolean; user_name?: string };
  return (answer.valid && answer.user_name) || null;
}

/** `refused` is about the listens, `denied` about the token. Anything else is worth trying again. */
export type Sent = "ok" | "refused" | "denied" | { retryAfterMs?: number };

async function submit(token: string, body: object): Promise<Sent> {
  try {
    const res = await fetch(`${API}/submit-listens`, {
      method: "POST",
      headers: headers(token),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return "ok";
    if (res.status === 401) return "denied";
    if (res.status === 400 || res.status === 413) return "refused";
    const seconds = Number(res.headers.get("X-RateLimit-Reset-In"));
    return res.status === 429 && seconds > 0 ? { retryAfterMs: seconds * 1000 } : {};
  } catch {
    return {}; // offline
  }
}

export const sendListens = (token: string, listens: Listen[]) =>
  submit(token, { listen_type: listens.length === 1 ? "single" : "import", payload: listens });

/** Shows on the person's ListenBrainz page while the song plays. Not kept there. */
export const sendPlayingNow = (token: string, { track_metadata }: Listen) =>
  submit(token, { listen_type: "playing_now", payload: [{ track_metadata }] });
