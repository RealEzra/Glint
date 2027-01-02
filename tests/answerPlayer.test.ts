import { afterAll, beforeAll, expect, test } from "bun:test";
import type { SnippetState } from "../src/lib/foryou/snippetPlayer";
import type { LocalTrack } from "../src/lib/local/types";
import { fakeApp } from "./fakeApp";

let AnswerPlayer: typeof import("../src/lib/foryou/answerPlayer").AnswerPlayer;
let putBack = () => {};
beforeAll(async () => {
  putBack = fakeApp(async () => null);
  ({ AnswerPlayer } = await import("../src/lib/foryou/answerPlayer"));
});
afterAll(() => putBack());

const line = (path: string) => ({ track: { path } as LocalTrack, startMs: 2000, lengthMs: 3000 });

function setUp() {
  const log: string[] = [];
  const tell: ((state: SnippetState) => void)[] = [];
  const player = new AnswerPlayer((i) => log.push(`line ${i}`), (i) => log.push(`fail ${i}`), (onChange) => {
    const n = tell.push(onChange) - 1;
    return { openAt: (t, s) => (onChange("loading"), log.push(`open ${n} ${t.path} ${s}`)), play: (s) => log.push(`play ${n} ${s}`), stop: () => {}, close: () => {} };
  });
  const take = () => log.splice(0);
  return { player, tell, take };
}

test("opens the next song while this one plays, and goes on right at its end", () => {
  const { player, tell, take } = setUp();
  player.play([line("a"), line("b"), line("c")]);
  expect(take()).toEqual(["line 0", "open 0 a 2", "play 0 3", "open 1 b 2"]);
  tell[1]("ready");
  tell[0]("ready");
  tell[0]("playing");
  expect(take()).toEqual([]);
  tell[0]("ready");
  expect(take()).toEqual(["line 1", "play 1 3", "open 0 c 2"]);
  tell[1]("playing");
  tell[1]("ready");
  tell[0]("playing");
  tell[0]("ready");
  expect(take()).toEqual(["line 2", "play 0 3", "line -1"]);
});

test("passes over a song that can't be opened, now or while it waits, and stays stopped", () => {
  const { player, tell, take } = setUp();
  player.play([line("a"), line("b"), line("c")]);
  take();
  tell[1]("failed");
  tell[0]("playing");
  tell[0]("ready");
  expect(take()).toEqual(["line 1", "fail 1", "line 2", "open 0 c 2", "play 0 3"]);
  player.stop();
  take();
  tell[0]("playing");
  tell[0]("ready");
  expect(take()).toEqual([]);
});
