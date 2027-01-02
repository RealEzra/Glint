import { describe, expect, test } from "bun:test";
import { LocalQueue } from "../src/lib/local/localQueue";

const make = (tracks = "abcde") => {
  const q = new LocalQueue<string>(() => 0);
  q.load([...tracks]);
  return q;
};
const up = (q: LocalQueue<string>) => q.upcoming.join("");

describe("a queue that was replaced", () => {
  const place = { positionMs: 42_000, isPlaying: true };

  test("comes back as it was, with its song and place", () => {
    const q = make();
    q.next();
    q.removeAt(0);
    q.shuffle = false;
    expect(q.replace([..."xyz"], place, 1, true)).toBe("y");
    expect(q.canUndo).toBe(true);
    q.next();
    expect(q.undo()).toEqual(place);
    expect([q.history.join(""), q.current, up(q), q.shuffle]).toEqual(["a", "b", "de", false]);
    expect(q.snapshot()!.songs.join("")).toBe("abde");
    // The step before that one still works
    expect(q.undo()).toBeNull();
    expect(up(q)).toBe("cde");
    expect(q.canUndo).toBe(false);
  });

  test("keeps songs that were added since then", () => {
    const q = make("abc");
    q.replace(["x"], place);
    q.append(["y"]);
    q.undo();
    expect(up(q)).toBe("bcy");
  });

  test("is still there after a few single songs", () => {
    const q = make("abc");
    for (const song of "wxyz") q.replace([song], place);
    q.undo();
    expect([q.current, up(q), q.canUndo]).toEqual(["a", "bc", false]);
  });

  test("clearing the one that came after it isn't taken back in another queue", () => {
    const q = make("abc");
    q.replace([..."xyz"], place);
    q.clearUpcoming();
    q.replace(["w"], place);
    q.undo();
    expect(up(q)).toBe("bc");
  });

  test("comes back when it was at its end and repeats", () => {
    const q = make("ab");
    q.next();
    q.replace(["x"], place);
    expect(q.canUndo).toBe(false);
    const again = make("ab");
    again.repeat = "context";
    again.next();
    again.replace(["x"], place);
    again.undo();
    expect([again.current, again.peekNext()]).toEqual(["b", "a"]);
  });

  test("only the last few are kept, and none when asked", () => {
    const q = make("ab");
    for (const songs of ["cd", "ef", "gh", "ij"]) q.replace([...songs], place);
    for (let i = 0; i < 3; i++) q.undo();
    expect([q.current, q.canUndo]).toEqual(["c", false]);
    q.replace([..."xyz"], place);
    q.removeAt(0);
    q.forgetLastQueues();
    q.undo();
    expect([up(q), q.canUndo]).toEqual(["yz", false]);
  });
});

describe("LocalQueue", () => {
  test("plays in order and stops at the end", () => {
    const q = make("ab");
    expect(q.current).toBe("a");
    expect(q.next()).toBe("b");
    expect(q.next()).toBeNull();
    expect(q.current).toBe("b");
  });

  test("looking ahead always matches what comes next", () => {
    const q = new LocalQueue<string>();
    q.shuffle = true;
    q.repeat = "context";
    q.load([..."abcde"]);
    for (let i = 0; i < 23; i++) {
      const ahead = q.peekNext()!;
      expect(q.next()).toBe(ahead);
    }
    const last = make("ab");
    last.next();
    expect(last.peekNext()).toBeNull();
    last.repeat = "context";
    expect(last.peekNext()).toBe("a");
    // A change to the queue also changes the next round
    last.append(["c"]);
    expect(last.peekNext()).toBe("c");
    last.repeat = "track";
    expect(last.peekNext(true)).toBe("b");
    expect(last.peekNext()).toBe("c");
  });

  test("goes back without losing the current track", () => {
    const q = make();
    q.next();
    expect(q.previous()).toBe("a");
    expect(up(q)).toBe("bcde");
    expect(q.previous()).toBeNull();
  });

  test("repeat all starts over; repeat one only applies when a track ends", () => {
    const q = make("ab");
    q.repeat = "context";
    q.next();
    expect(q.next()).toBe("a");
    q.repeat = "track";
    expect(q.next(true)).toBe("a");
    expect(q.next()).toBe("b");
  });

  test("moves, removes, and jumps", () => {
    const q = make();
    q.move(3, 0);
    expect(up(q)).toBe("ebcd");
    q.removeAt(1);
    expect(up(q)).toBe("ecd");
    expect(q.jumpTo(1)).toBe("c");
    expect(up(q)).toBe("d");
    expect(q.history.join("")).toBe("ae");
  });

  test("removed tracks do not return on repeat", () => {
    const q = make("abc");
    q.repeat = "context";
    q.removeAt(0);
    q.next();
    expect(q.next()).toBe("a");
    expect(up(q)).toBe("c");
  });

  test("shuffle keeps every track and turning it off restores the order", () => {
    const q = make();
    q.setShuffle(true);
    expect(up(q)).not.toBe("bcde");
    expect([...q.upcoming].sort().join("")).toBe("bcde");
    q.setShuffle(false);
    expect(up(q)).toBe("bcde");
  });

  test("discarding unplayable tracks ends even with repeat on", () => {
    const q = make("ab");
    q.repeat = "context";
    expect(q.discardCurrent()).toBe("b");
    expect(q.discardCurrent()).toBeNull();
  });

  test("a song that leads moves there without being added or changing Undo", () => {
    const queue = new LocalQueue<string>();
    queue.load([..."abcd"], 0);
    queue.lead("c");
    expect([queue.history.join(""), queue.current, queue.upcoming.join("")]).toEqual(["a", "c", "bd"]);
    queue.lead("a");
    expect([queue.history.join(""), queue.current, queue.upcoming.join("")]).toEqual(["ac", "a", "bd"]);
    queue.lead("x");
    expect([queue.current, queue.upcoming.join(""), queue.snapshot()!.songs.join("")]).toEqual(["x", "bd", "axbcd"]);
    expect(queue.canUndo).toBe(false);
  });

  test("songs that can't be played come back in order", () => {
    const q = new LocalQueue<string>(() => 0);
    q.load([..."abcd"], 1);
    expect(q.discardCurrent()).toBe("c");
    expect(q.discardCurrent()).toBe("d");
    expect(q.discardCurrent()).toBeNull();
    expect(q.brokenCount).toBe(3);
    q.restoreBroken();
    expect([q.current, up(q), q.history.join(""), q.brokenCount]).toEqual(["b", "cd", "a", 0]);
    expect(q.snapshot()!.songs.join("")).toBe("abcd");
  });

  test("a song that can't be played stays out once another one plays", () => {
    const q = new LocalQueue<string>(() => 0);
    q.load([..."abc"], 1);
    q.discardCurrent();
    q.forgetBroken();
    q.restoreBroken();
    expect([q.current, up(q), q.history.join("")]).toEqual(["c", "", "a"]);
  });

  test("starts at a chosen track and can go back to earlier ones", () => {
    const q = new LocalQueue<string>(() => 0);
    expect(q.load([..."abcd"], 2)).toBe("c");
    expect(up(q)).toBe("d");
    expect(q.previous()).toBe("b");
  });

  test("shuffling from a chosen track keeps it first and still plays everything", () => {
    const q = new LocalQueue<string>(() => 0);
    q.shuffle = true;
    expect(q.load([..."abcd"], 2)).toBe("c");
    expect([...q.upcoming].sort().join("")).toBe("abd");
    q.setShuffle(false);
    expect(up(q)).toBe("dab");
  });

  test("turning shuffle on includes the songs above the chosen one, but not the ones that played", () => {
    const q = new LocalQueue<string>(() => 0);
    q.load([..."abcde"], 3);
    q.next();
    expect([q.history.join(""), q.unheard, up(q)]).toEqual(["abcd", 3, ""]);
    q.setShuffle(true);
    expect([q.history.join(""), q.unheard]).toEqual(["d", 0]);
    expect([...q.upcoming].sort().join("")).toBe("abc");
    q.setShuffle(false);
    expect(up(q)).toBe("abc");
  });

  test("a song above the chosen one counts as played once Previous went back to it", () => {
    const q = new LocalQueue<string>(() => 0);
    q.load([..."abcd"], 2);
    expect(q.previous()).toBe("b");
    q.next();
    q.setShuffle(true);
    expect([q.history.join(""), [...q.upcoming].sort().join("")]).toEqual(["b", "ad"]);
  });

  test("shuffling never brings songs twice after a round, or back after clearing", () => {
    const q = new LocalQueue<string>(() => 0);
    q.repeat = "context";
    q.load([..."abc"], 2);
    q.next();
    q.setShuffle(true);
    expect([...q.upcoming].sort().join("")).toBe("bc");
    const cleared = new LocalQueue<string>(() => 0);
    cleared.load([..."abcd"], 2);
    cleared.clearUpcoming();
    cleared.setShuffle(true);
    expect(up(cleared)).toBe("");
  });

  test("play next goes right after the current track, also when repeating", () => {
    const q = make("abc");
    q.next();
    q.playNext(["x", "y"]);
    expect(up(q)).toBe("xyc");
    q.repeat = "context";
    for (let i = 0; i < 4; i++) q.next();
    expect([q.current, ...q.upcoming].join("")).toBe("abxyc");
  });
});

describe("undo", () => {
  test("puts removed, moved and cleared songs back, last change first", () => {
    const q = make("abcde");
    q.move(0, 2);
    q.removeAt(3);
    expect(up(q)).toBe("cdb");
    q.clearUpcoming();
    expect(up(q)).toBe("");
    expect(q.current).toBe("a");
    q.undo();
    expect(up(q)).toBe("cdb");
    q.undo();
    expect(up(q)).toBe("cdbe");
    q.undo();
    expect(up(q)).toBe("bcde");
    expect(q.canUndo).toBe(false);
  });

  test("finds the right place after songs have played", () => {
    const q = make("abcde");
    q.removeAt(2); // d
    q.next();
    q.undo();
    expect(up(q)).toBe("cde");
    q.move(0, 2); // c to the end
    q.jumpTo(2); // and it plays
    q.undo();
    expect(up(q)).toBe("");
    expect(q.current).toBe("c");
  });

  test("repeating follows a cleared and restored queue", () => {
    const q = make("abc");
    q.repeat = "context";
    q.next();
    q.clearUpcoming();
    expect(q.next()).toBe("b");
    q.append(["x"]);
    q.undo();
    expect(up(q)).toBe("cx");
    q.next();
    q.next();
    expect([q.next(), q.next(), q.next(), q.next()].join("")).toBe("abcx");
  });
});

describe("saving", () => {
  test("a restored queue goes on exactly like the first one", () => {
    const q = make("abcdef");
    q.jumpTo(1);
    q.move(0, 2);
    q.removeAt(0);
    q.shuffle = true;
    q.repeat = "context";
    const copy = new LocalQueue<string>(() => 0);
    expect(copy.restore(JSON.parse(JSON.stringify(q.snapshot())))).toBe("c");
    expect(copy.history.join("")).toBe("ab");
    const play = (x: LocalQueue<string>) => Array.from({ length: 12 }, () => x.next()).join("");
    expect(play(copy)).toBe(play(q));
    copy.setShuffle(false);
    q.setShuffle(false);
    expect(up(copy)).toBe(up(q));
  });

  test("shuffling still finds the songs above after a restart, and after Undo", () => {
    const q = new LocalQueue<string>(() => 0);
    q.load([..."abcd"], 2);
    const copy = new LocalQueue<string>(() => 0);
    copy.restore(JSON.parse(JSON.stringify(q.snapshot())));
    q.replace(["x"], { positionMs: 0, isPlaying: true });
    q.undo();
    for (const queue of [copy, q]) {
      queue.setShuffle(true);
      expect([...queue.upcoming].sort().join("")).toBe("abd");
    }
  });

  test("songs that a jump passed over aren't recent, but Previous finds them", () => {
    const q = new LocalQueue<string>(() => 0);
    q.load([..."abcde"]);
    q.next();
    q.jumpTo(1);
    expect(q.history.join("")).toBe("abc");
    const copy = new LocalQueue<string>();
    copy.restore(JSON.parse(JSON.stringify(q.snapshot())));
    for (const queue of [q, copy]) expect(queue.recent(6).join("")).toBe("ba");
    q.replace(["x"], { positionMs: 0, isPlaying: true });
    q.undo();
    expect(q.recent(6).join("")).toBe("ba");
    // Going back to one is hearing it
    expect(q.previous()).toBe("c");
    q.next();
    expect(q.recent(2).join("")).toBe("cb");
    // The ones above the song that was picked weren't heard either
    q.load([..."abcd"], 2);
    q.next();
    expect(q.recent(6).join("")).toBe("c");
  });

  test("a song nobody heard isn't recent in the next round either", () => {
    const q = new LocalQueue<string>();
    q.repeat = "context";
    q.load([..."abcd"], 2);
    for (let i = 0; i < 3; i++) q.next(true);
    expect([q.current, q.recent(6).join("")]).toEqual(["b", "adc"]);
  });

  test("nothing to save without a current song", () => {
    expect(new LocalQueue<string>().snapshot()).toBeNull();
  });
});
