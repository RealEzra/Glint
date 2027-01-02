import type { LocalTrack } from "@/lib/local/types";
import { usePlayerStore } from "@/store/playerStore";

const LOOK_MS = 150;
const RETRY_MS = 700;
const GIVE_UP_MS = 12_000;
const CLOSE_MS = 3000;

/** Goes up with each call, so only the newest one still moves the song. */
let turn = 0;

/** Plays songs, and begins the first one at a place inside it. Files can take a moment to open, and only then can it go there. */
export async function playFrom(tracks: LocalTrack[], startIndex: number, atMs: number): Promise<void> {
  const mine = ++turn;
  await usePlayerStore.getState().playLocalTracks(tracks, { startIndex, shuffle: false });
  goThere(tracks[startIndex].path, atMs, mine);
}

/** Goes to a place in another song right away. What's up next comes after it, and Previous goes back. */
export async function jumpTo(track: LocalTrack, atMs: number): Promise<void> {
  const mine = ++turn;
  if (await usePlayerStore.getState().queueLocalTracks([track], "next")) await usePlayerStore.getState().nextTrack();
  goThere(track.path, atMs, mine);
}

/** Seeks once the song has opened. */
function goThere(song: string, atMs: number, mine: number) {
  const began = Date.now();
  let asked = 0;
  const timer = window.setInterval(() => {
    const now = Date.now();
    const player = usePlayerStore.getState();
    const path = player.localPlaying()?.path;
    if (mine !== turn || now - began > GIVE_UP_MS) return window.clearInterval(timer);
    // The last song may still be there for a moment
    if (path !== song || !player.isPlaying) return;
    const at = player.progressMs + (now - player.progressUpdatedAt) * player.speed;
    if (asked > 0 && Math.abs(at - atMs) < CLOSE_MS + (now - asked)) return window.clearInterval(timer);
    if (now - asked < RETRY_MS) return;
    asked = now;
    void player.seek(atMs);
  }, LOOK_MS);
}
