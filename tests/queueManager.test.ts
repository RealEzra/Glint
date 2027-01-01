import { describe, expect, test } from "bun:test";
import { planMove, SoloistQueueManager } from "../src/lib/soloist/queueManager";
import type { SoloistParsedTrack } from "../src/lib/soloist/soloistClient";

const uri = (n: string) => `spotify:track:${n}`;
const entry = (n: string, source: string, uid = `${source}-${n}`): SoloistParsedTrack => ({
  id: uri(n),
  uri: uri(n),
  title: n,
  artist: "",
  album: "",
  coverUrl: null,
  durationMs: 1,
  queueSource: source,
  queueUid: uid,
});
const names = (list: SoloistParsedTrack[]) => list.map((t) => t.title).join("");

/** Minimal stand-in for Soloist's queue behaviour. */
function fakeSoloist(
  initial: SoloistParsedTrack[],
  opts: { uriUids?: boolean; queueFirst?: boolean; rejectAdds?: boolean } = {}
) {
  let queue = [...initial];
  let added = 0;
  const played: string[] = [];
  const sent: string[] = [];
  const errors: string[] = [];
  const heard: string[] = [];
  let muted = false;
  let remaining: number | null = null;
  let shown: SoloistParsedTrack[] = [];

  const manager = new SoloistQueueManager({
    autoSkip: true,
    delays: { betweenAdds: 0, settle: 5, duplicateEvent: 0 },
    onChange: (v) => (shown = v),
    onError: (e) => errors.push(e),
    setMuted: (m) => (muted = m),
    remainingMs: () => remaining,
    send: (command, extra) => {
      sent.push(command);
      queueMicrotask(() => {
        if (command === "skip_next") advance();
        if (command === "get_queue") manager.handleQueue([...queue]);
        if (command === "add_to_queue" && !opts.rejectAdds) {
          const name = String(extra!.uri).split(":")[2];
          const uid = opts.uriUids ? uri(name) : `added-${added++}`;
          const at = queue.filter((e) => e.queueSource === "queue").length;
          queue.splice(at, 0, entry(name, "queue", uid));
          manager.handleQueue([...queue]);
        }
      });
      return true;
    },
  });
  const advance = () => {
    const next = queue.shift();
    if (!next) {
      played.push(""); // skipped past the end: silence
      return;
    }
    played.push(next.title);
    if (!muted) heard.push(next.title);
    if (opts.queueFirst) manager.handleQueue([...queue]);
    manager.handleTrack(next.uri, true);
    if (!opts.queueFirst) manager.handleQueue([...queue]);
  };
  manager.handleQueue([...queue]);
  const flush = () => new Promise((r) => setTimeout(r, 30));
  /** Tracks that stay on, i.e. were not skipped straight away. */
  const playThrough = async () => {
    const kept: string[] = [];
    while (queue.length) {
      advance();
      await flush();
      kept.push(played[played.length - 1]);
    }
    return kept.join("");
  };
  const setRemaining = (ms: number | null) => {
    remaining = ms;
    manager.handlePlayback();
  };
  return { heard, isMuted: () => muted, setRemaining, manager, sent, errors, played, flush, playThrough, advance, shown: () => names(shown) };
}

const mixed = () => [
  entry("a", "queue"),
  entry("b", "queue"),
  entry("c", "context"),
  entry("d", "context"),
  entry("e", "context"),
];

describe("planMove", () => {
  test("re-adds only what is needed", () => {
    const readd = (from: number, to: number) => names(planMove(mixed(), from, to)!.readd);
    expect(readd(0, 1)).toBe("ba");
    expect(readd(2, 0)).toBe("cab");
    // Moving within the playlist re-adds everything from its first entry
    expect(readd(4, 3)).toBe("ced");
  });

  test("ignores moves that change nothing or are out of range", () => {
    expect(planMove(mixed(), 1, 1)).toBeNull();
    expect(planMove(mixed(), 0, 9)).toBeNull();
  });
});

describe("SoloistQueueManager", () => {
  for (const queueFirst of [true, false]) {
    for (const uriUids of [true, false]) {
      test(`every move plays in the shown order (queueFirst=${queueFirst}, uriUids=${uriUids})`, async () => {
        const moves = [0, 1, 2, 3, 4].flatMap((from) =>
          [0, 1, 2, 3, 4].filter((to) => to !== from).map((to) => [from, to])
        );
        await Promise.all(
          moves.map(async ([from, to]) => {
            const start = uriUids ? mixed().map((e) => ({ ...e, queueUid: e.uri })) : mixed();
            const s = fakeSoloist(start, { queueFirst, uriUids });
            await s.manager.move(from, to);
            const expected = [..."abcde"];
            expected.splice(to, 0, expected.splice(from, 1)[0]);
            expect(s.shown()).toBe(expected.join(""));
            expect(await s.playThrough()).toBe(expected.join(""));
          })
        );
      });
    }

    test(`skips removed tracks, including neighbours (queueFirst=${queueFirst})`, async () => {
      const s = fakeSoloist(mixed(), { queueFirst });
      s.manager.remove(1);
      s.manager.remove(1);
      expect(s.shown()).toBe("ade");
      expect(await s.playThrough()).toBe("ade");
    });

    test(`jumps to a track without starting a new context (queueFirst=${queueFirst})`, async () => {
      const s = fakeSoloist(mixed(), { queueFirst });
      s.manager.remove(0);
      s.manager.jumpTo(2); // b c [d] e
      await s.flush();
      expect(s.played.join("")).toBe("abcd");
      expect(s.sent).not.toContain("play");
      expect(s.shown()).toBe("e");
      expect(s.errors).toEqual([]);
    });
  }

  test("removed tracks are never heard when a song ends by itself", async () => {
    const s = fakeSoloist(mixed());
    s.manager.remove(0);
    s.manager.remove(0);
    s.setRemaining(270);
    await s.flush();
    expect(s.isMuted()).toBe(true);
    s.advance();
    await s.flush();
    expect(s.played.join("")).toBe("abc");
    // "c" starts while still muted and sound returns as soon as it is current
    expect(s.heard).toEqual([]);
    expect(s.isMuted()).toBe(false);
  });

  test("skipping by hand and jumping are silent until the wanted track", async () => {
    const s = fakeSoloist(mixed());
    s.manager.remove(0);
    s.manager.beforeSkip();
    s.advance();
    await s.flush();
    expect(s.isMuted()).toBe(false);
    s.manager.jumpTo(2);
    expect(s.isMuted()).toBe(true);
    await s.flush();
    expect(s.played.join("")).toBe("abcde");
    expect(s.heard).toEqual([]);
    expect(s.isMuted()).toBe(false);
  });

  test("does not mute when the next track is wanted, and unmutes on disconnect", async () => {
    const s = fakeSoloist(mixed());
    s.setRemaining(0);
    s.manager.beforeSkip();
    await s.flush();
    expect(s.isMuted()).toBe(false);
    s.manager.remove(0);
    await s.flush();
    expect(s.isMuted()).toBe(true);
    s.manager.reset();
    expect(s.isMuted()).toBe(false);
  });

  test("removing one of two identical entries keeps the other", async () => {
    const s = fakeSoloist([entry("a", "context", uri("a")), entry("b", "context"), entry("a", "context", uri("a"))]);
    s.manager.remove(0);
    expect(s.shown()).toBe("ba");
    expect(await s.playThrough()).toBe("ba");
  });

  test("restores originals when Spotify rejects the re-added tracks", async () => {
    const s = fakeSoloist(mixed(), { rejectAdds: true });
    await s.manager.move(0, 2);
    expect(s.shown()).toBe("abcde");
  });

  test("stops jumping if the queue changed underneath it", async () => {
    const s = fakeSoloist(mixed());
    s.manager.jumpTo(3);
    s.manager.handleTrack(uri("other"), true);
    expect(s.errors.length).toBe(1);
  });

  test("a truncated broadcast does not lose removals further down", () => {
    const long = Array.from({ length: 20 }, (_, i) => entry(String.fromCharCode(97 + i), "context"));
    const s = fakeSoloist(long);
    s.manager.remove(15);
    s.manager.handleQueue(long.slice(0, 10));
    s.manager.handleQueue(long);
    expect(s.shown()).toBe("abcdefghijklmnoqrst");
  });

  test("windows without auto-skip never skip", () => {
    const sent: string[] = [];
    const m = new SoloistQueueManager({
      autoSkip: false,
      onChange: () => {},
      onError: () => {},
      setMuted: () => sent.push("mute"),
      remainingMs: () => 0,
      send: (c) => sent.push(c) > 0,
    });
    m.handleQueue(mixed());
    m.remove(0);
    m.handleTrack(uri("a"), true);
    expect(sent).toEqual([]);
  });
});
