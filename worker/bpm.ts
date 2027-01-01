/** Looks up BPM and key on GetSongBPM for the app, so the key for it never leaves this Worker. */

export interface BpmEnv {
  /** Stored with `bunx wrangler secret put GETSONGBPM_KEY`, never in this repo. */
  GETSONGBPM_KEY?: string;
  BPM_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

export interface BpmResult {
  title: string;
  artist: string;
  album: string;
  bpm: number | null;
  key: string | null;
  url: string;
}

const SEARCH = "https://api.getsong.co/search/";
const DAY = 24 * 60 * 60;
const MAX_LENGTH = 200;

/** The app on Windows and Android, on macOS and Linux, and while it's being developed. */
export const APP_ORIGINS = ["http://tauri.localhost", "tauri://localhost", "http://localhost:1420"];

const clean = (text: string | null) => (text ?? "").replace(/\s+/g, " ").trim().toLowerCase();

export function readResults(body: unknown): BpmResult[] {
  const search = (body as { search?: unknown } | null)?.search;
  // It's an object with an error when nothing was found
  if (!Array.isArray(search)) return [];
  return search.flatMap((song) => {
    const bpm = Math.round(Number(song?.tempo));
    const key = typeof song?.key_of === "string" ? song.key_of.trim() : "";
    const url = String(song?.uri ?? "");
    if (!song?.title || !song.artist?.name || !url.startsWith("https://getsongbpm.com/") || (!(bpm > 0) && !key)) return [];
    return [{ title: String(song.title), artist: String(song.artist.name), album: String(song.album?.title ?? ""), bpm: bpm > 0 ? bpm : null, key: key || null, url }];
  });
}

export async function answerBpm(
  request: Request,
  env: BpmEnv,
  cache: Pick<Cache, "match" | "put">,
  later: (work: Promise<unknown>) => void
): Promise<Response> {
  const origin = request.headers.get("Origin");
  const reply = (status: number, body: unknown, maxAge = 0) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": maxAge ? `public, max-age=${maxAge}` : "no-store",
        Vary: "Origin",
        ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
      },
    });
  if (origin && !APP_ORIGINS.includes(origin)) return new Response("Only for Glint", { status: 403 });
  if (request.method !== "GET") return reply(405, { error: "Use GET" });

  const url = new URL(request.url);
  const [title, artist] = [clean(url.searchParams.get("title")), clean(url.searchParams.get("artist"))];
  if (!title || !artist || title.length > MAX_LENGTH || artist.length > MAX_LENGTH) return reply(400, { error: "Needs a title and an artist" });

  const saved = new Request(`${url.origin}/api/bpm?${new URLSearchParams({ title, artist })}`);
  const known = await cache.match(saved);
  if (known) return reply(200, await known.json(), DAY);

  if (!env.GETSONGBPM_KEY) return reply(503, { error: "Not set up" });
  // Everyone shares one key, so one person can't use up its hourly limit
  const allowed = await env.BPM_LIMIT?.limit({ key: request.headers.get("CF-Connecting-IP") ?? "unknown" });
  if (allowed && !allowed.success) return reply(429, { error: "Too many requests" });

  const lookup = `song:${encodeURIComponent(title)}%20artist:${encodeURIComponent(artist)}`;
  let results: BpmResult[];
  try {
    const res = await fetch(`${SEARCH}?type=both&limit=20&lookup=${lookup}`, {
      headers: { "X-API-KEY": env.GETSONGBPM_KEY, "User-Agent": "Glint (https://glintmedia.app)" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok && res.status !== 404) {
      console.error(`GetSongBPM answered ${res.status}`);
      return reply(502, { error: "GetSongBPM isn't available" });
    }
    results = res.ok ? readResults(await res.json()) : [];
  } catch (err) {
    console.error("GetSongBPM:", err);
    return reply(502, { error: "GetSongBPM isn't available" });
  }
  // Songs that are missing today may be added later
  const keep = new Response(JSON.stringify({ results }), {
    headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${results.length > 0 ? 30 * DAY : DAY}` },
  });
  later(cache.put(saved, keep));
  return reply(200, { results }, DAY);
}
