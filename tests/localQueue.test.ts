import { describe, expect, test } from "bun:test";
import { LocalQueue } from "../src/lib/local/localQueue";

const make = (tracks = "abcde") => {
  const q = new LocalQueue<string>(() => 0);
  q.load([...tracks]);
  return q;
};
const up = (q: LocalQueue<string>) => q.upcoming.join("");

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

  test("nothing to save without a current song", () => {
    expect(new LocalQueue<string>().snapshot()).toBeNull();
  });
});
