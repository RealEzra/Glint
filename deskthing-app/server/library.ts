// The library and the queue for the Car Thing, which has no network of its own.
import { fetchWithin } from "../../src/lib/companion/connection";
import type { Hands, RemoteRequest } from "../../src/lib/companion/protocol";

/** The computer needs up to 8 seconds, and then says so itself. */
const TIMEOUT_MS = 10_000;
const UNREACHABLE = "Can't reach Glint on your computer. Check that it's open.";

/** For what the dial does, where an old answer is of no use. */
const HANDS_TIMEOUT_MS = 1000;

export type LibraryAnswer = { ok: true; [key: string]: unknown } | { ok: false; error: string };

/** Asks Glint on the computer, which checks the request. The error is for the person at the Car Thing. */
export async function askLibrary(baseUrl: string, request: RemoteRequest): Promise<LibraryAnswer> {
  try {
    const res = await fetchWithin(TIMEOUT_MS, `${baseUrl}/api/library`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    const answer = await res.json().catch(() => null);
    if (res.ok && answer?.ok) return answer;
    // DeskThing has no place to type a pairing code
    if (res.status === 401) return { ok: false, error: "On your computer, turn on Allow all devices without pairing in Settings > Phones and TVs." };
    if (res.status === 404) return { ok: false, error: "Update Glint on your computer to choose music here." };
    return { ok: false, error: typeof answer?.error === "string" ? answer.error : UNREACHABLE };
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

/** Tells Glint what the dial holds in the Remix view. */
export async function askHands(baseUrl: string, hands: Hands): Promise<LibraryAnswer | { ok: false; error: string; refused: true }> {
  try {
    const res = await fetchWithin(HANDS_TIMEOUT_MS, `${baseUrl}/api/host`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "effects", hands }),
    });
    // Versions before this knew neither the loop nor the Car Thing
    if ([400, 401, 403, 404].includes(res.status)) return { ok: false, error: "Update Glint on your computer to remix here.", refused: true };
    const answer = await res.json().catch(() => null);
    // Without the pictures of pads, which would be sent over USB many times a second for nothing
    return res.ok && answer?.ok ? { ok: true, works: answer.works === true } : { ok: false, error: UNREACHABLE };
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

/** Where to get a cover that the library named: from Glint, or from Spotify for songs up next there. */
export function coverAddress(baseUrl: string, cover: unknown): string | null {
  if (typeof cover !== "string") return null;
  if (cover.startsWith("/api/cover?id=")) return baseUrl + cover;
  return /^https:\/\/([\w-]+\.)?(scdn\.co|spotifycdn\.com)\//.test(cover) ? cover : null;
}
