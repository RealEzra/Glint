import { expect, test } from "bun:test";
import { countsAsListen, type Listen, type Sent, toListen } from "../src/lib/scrobble/listenBrainz";
import { ListenQueue, MAX_WAITING, type QueueProblem } from "../src/lib/scrobble/listenQueue";

const song = { title: "Song", artist: "Someone", album: "Album", durationMs: 200_000.4 };

test("a play counts after half the song or 4 minutes", () => {
  expect(countsAsListen(99_000, 200_000)).toBe(false);
  expect(countsAsListen(100_000, 200_000)).toBe(true);
  expect(countsAsListen(239_000, 3_600_000)).toBe(false);
  expect(countsAsListen(240_000, 3_600_000)).toBe(true);
  // Live streams have no length
  expect(countsAsListen(100_000, 0)).toBe(false);
});

test("sends what ListenBrainz needs, and nothing it can't use", () => {
  const listen = toListen({ ...song, uri: "spotify:track:abc123" }, 1_700_000_000_999)!;
  expect(listen.listened_at).toBe(1_700_000_000);
  expect(listen.track_metadata).toMatchObject({ artist_name: "Someone", track_name: "Song", release_name: "Album" });
  expect(listen.track_metadata.additional_info).toMatchObject({
    submission_client: "Glint", duration_ms: 200_000, spotify_id: "https://open.spotify.com/track/abc123",
  });
  expect(toListen({ ...song, album: " ", uri: "file:x" }, 0)!.track_metadata).not.toHaveProperty("release_name");
  expect(toListen({ ...song, artist: "Unknown Artist" }, 0)).toBeNull();
  expect(toListen({ ...song, title: "" }, 0)).toBeNull();
});

const listen = (n: number): Listen => ({ ...toListen(song, 0)!, listened_at: n });

function make(answer: (batch: number[]) => Sent, waiting: Listen[] = []) {
  const sent: number[][] = [];
  const timers: { run: () => void; ms: number }[] = [];
  const state = { saved: waiting, count: -1, problem: null as QueueProblem };
  const queue = new ListenQueue({
    waiting,
    save: (saved) => (state.saved = saved),
    send: async (listens) => {
      const batch = listens.map((l) => l.listened_at);
      sent.push(batch);
      return answer(batch);
    },
    changed: (count, problem) => Object.assign(state, { count, problem }),
    later: (run, ms) => {
      const timer = { run, ms };
      timers.push(timer);
      return () => void (timer.run = () => {});
    },
  });
  return { queue, sent, timers, state };
}
const settle = () => new Promise((r) => setTimeout(r, 5));

test("plays wait while offline, then go out together", async () => {
  let online = false;
  const q = make(() => (online ? "ok" : {}));
  q.queue.add(listen(1));
  await settle();
  expect(q.state).toMatchObject({ count: 1, problem: "retrying" });
  q.queue.add(listen(2));
  await settle();
  expect(q.state.saved).toHaveLength(2);
  expect(q.timers.map((t) => t.ms)).toEqual([60_000, 120_000]);
  online = true;
  q.timers[1].run();
  await settle();
  expect(q.sent[q.sent.length - 1]).toEqual([1, 2]);
  expect(q.state).toEqual({ saved: [], count: 0, problem: null });
});

test("one bad play doesn't hold up the others", async () => {
  const q = make((batch) => (batch.includes(2) ? "refused" : "ok"), [1, 2, 3].map(listen));
  await q.queue.flush();
  expect(q.sent).toEqual([[1, 2, 3], [1], [2], [3]]);
  expect(q.state.saved).toEqual([]);
});

test("a token that stopped working keeps the plays and stops asking", async () => {
  const q = make(() => "denied", [listen(1)]);
  await q.queue.flush();
  q.queue.add(listen(2));
  await settle();
  expect(q.sent).toHaveLength(1);
  expect(q.state).toMatchObject({ count: 2, problem: "denied" });
  expect(q.state.saved).toHaveLength(2);
});

test("waits as long as ListenBrainz asks, and stops when disconnected", async () => {
  const q = make(() => ({ retryAfterMs: 7000 }), [listen(1)]);
  await q.queue.flush();
  expect(q.timers[0].ms).toBe(7000);
  q.queue.stop();
  q.timers[0].run();
  await settle();
  expect(q.sent).toHaveLength(1);
});

test("a play added while sending isn't lost, and the queue has an end", async () => {
  const q = make(() => "ok");
  q.queue.add(listen(1));
  q.queue.add(listen(2));
  await settle();
  expect(q.sent).toEqual([[1], [2]]);
  const full = make(() => ({}), Array.from({ length: MAX_WAITING }, (_, i) => listen(i)));
  full.queue.add(listen(9999));
  expect(full.state.saved).toHaveLength(MAX_WAITING);
  expect(full.state.saved[0].listened_at).toBe(1);
});
