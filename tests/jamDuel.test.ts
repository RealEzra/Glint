import { expect, test } from "bun:test";
import { DUEL_THEMES, fitsTheme, PICK_MS, RESULT_MS, themeText, VOTE_MS } from "../src/lib/jam/duel";
import { type ClientMessage, type JamState, readClientMessage } from "../src/lib/jam/protocol";
import { JamRoom, KEEP_PLACE_MS } from "../src/lib/jam/room";

const T = 1_000_000;
const song = (title: string, durationMs = 3_600_000) => ({ title, artist: "Someone", album: "", durationMs });

/** The ones with an older Glint have a star in their name. */
function open(...names: string[]) {
  const room = JamRoom.create("ABCD2345", T);
  const ids = names.map((name) => room.join({ type: "join", version: 1, name, ...(!name.endsWith("*") && { duels: true }) }, T) as number);
  const say = (id: number, message: ClientMessage, now = T) => {
    room.take(now);
    room.handle(id, message, now);
    return room.take(now);
  };
  const add = (id: number, title: string) => say(id, { type: "add", song: song(title), positionMs: 0 });
  const pick = (id: number, title: string, now = T) => say(id, { type: "duelPick", song: song(title) }, now);
  const vote = (id: number, side: 0 | 1, now = T) => say(id, { type: "duelVote", side }, now);
  return { room, ids, say, add, pick, vote, state: (): JamState => room.state(), titles: () => room.state().queue.map((q) => q.title) };
}

test("two pick in secret, the others vote, and the winner's song plays next", () => {
  const { ids: [a, b, c, d, e], say, add, pick, vote, state, titles } = open("A", "B", "C", "D", "E");
  add(a, "Now");
  add(a, "Later");
  // Only the host starts one, as with everything that decides the music
  expect(say(b, { type: "duel", theme: "night", by: [b, c] })).toEqual([{ to: b, message: { type: "refused", why: "not-allowed" } }]);
  say(a, { type: "duel", theme: "night", by: [b, c] });
  expect(state().duel).toMatchObject({ theme: "night", by: [b, c], phase: "picking", picked: [false, false], songs: null, until: T + PICK_MS });
  pick(d, "Not asked");
  vote(d, 0);
  const secret = pick(b, "Night one");
  expect(JSON.stringify(secret)).not.toContain("Night one");
  expect(state().duel).toMatchObject({ picked: [true, false], voted: [] });
  pick(b, "Night two");
  pick(c, "Midnight");
  expect(state().duel).toMatchObject({ phase: "voting", songs: [{ title: "Night two" }, { title: "Midnight" }], until: T + VOTE_MS, result: null });
  // Too late to change it, and nobody votes for themselves
  pick(b, "Night three");
  vote(b, 0);
  vote(a, 0);
  vote(a, 1);
  const voted = vote(d, 1);
  expect(JSON.stringify(voted)).not.toContain("side");
  expect(state().duel).toMatchObject({ phase: "voting", voted: [a, d] });
  vote(e, 0);
  expect(state().duel).toMatchObject({ phase: "over", result: { votes: [1, 2], winners: [1] } });
  expect(state().queue[0]).toMatchObject({ title: "Midnight", by: c, byName: "C", duel: true });
  expect(titles()).toEqual(["Midnight", "Later"]);
});

test("a tie plays both, and someone who doesn't pick in time has lost", () => {
  const { room, ids: [a, b, c, d], say, pick, vote, state, titles } = open("A", "B", "C", "D");
  say(a, { type: "duel", theme: "short", by: [a, b] });
  pick(a, "One");
  pick(b, "Two");
  vote(c, 0);
  vote(d, 1);
  // Nothing was on, so it starts right away
  expect([state().now?.song.title, ...titles()]).toEqual(["One", "Two"]);
  expect(state().duel?.result).toEqual({ votes: [1, 1], winners: [0, 1] });
  expect(room.wakeAt()).toBe(T + RESULT_MS);
  room.tick(T + RESULT_MS);
  expect(state().duel).toBeNull();

  const later = T + 100_000;
  say(a, { type: "duel", theme: "short", by: [c, d] }, later);
  pick(d, "Three", later);
  // The server may have slept
  const woken = JamRoom.restore(JSON.parse(JSON.stringify(room.save())));
  woken.tick(later + PICK_MS);
  expect(woken.state().duel).toMatchObject({ phase: "over", songs: [null, { title: "Three" }], result: { votes: [0, 0], winners: [1] } });
  expect(woken.state().queue[0].title).toBe("Three");
  // Nobody picked
  woken.handle(a, { type: "duel", theme: "short", by: [c, d] }, later + PICK_MS);
  woken.tick(later + PICK_MS * 3);
  expect(woken.state().duel).toBeNull();
});

test("it doesn't wait for people who can't vote, and ends when one of the two leaves", () => {
  const { room, ids: [a, b, c, old], say, pick, vote, state } = open("A", "B", "C", "Old*");
  expect(state().members.map((m) => m.duels)).toEqual([true, true, true, false]);
  for (const by of [[b, old], [b, b], [b, 99]] as [number, number][]) say(a, { type: "duel", theme: "night", by });
  expect(state().duel).toBeNull();
  say(a, { type: "duel", theme: "night", by: [a, b] });
  pick(a, "One");
  pick(b, "Two");
  room.gone(c, T);
  // Nobody is left who could vote
  expect(state().duel?.phase).toBe("over");

  say(a, { type: "duel", theme: "night", by: [a, b] });
  expect(state().duel?.phase).toBe("picking");
  say(b, { type: "leave" });
  expect(state().duel).toBeNull();
  say(a, { type: "duel", theme: "night", by: [a, b] });
  expect(state().duel).toBeNull();
  vote(a, 0);
  say(a, { type: "duelEnd" });
});

test("the two can call it off", () => {
  const { ids: [a, b, c, d], say, state } = open("A", "B", "C", "D");
  say(a, { type: "duel", theme: "night", by: [b, c] });
  say(d, { type: "duelEnd" });
  expect(state().duel).not.toBeNull();
  say(c, { type: "duelEnd" });
  expect(state().duel).toBeNull();
});

test("a won song isn't someone's turn with the aux", () => {
  const { ids: [a, b, c], say, add, pick, vote, state, titles } = open("A", "B", "C");
  say(a, { type: "settings", change: { aux: true } });
  add(a, "a1");
  add(b, "b1");
  add(c, "c1");
  say(a, { type: "duel", theme: "night", by: [b, c] });
  pick(b, "won");
  pick(c, "lost");
  vote(a, 0);
  expect(titles()).toEqual(["won", "b1", "c1"]);
  // Their next pick is a new one, and doesn't take the place of what they won
  add(b, "b2");
  expect(titles()).toEqual(["won", "b2", "c1"]);
  say(a, { type: "skip" });
  expect(state().now?.song).toMatchObject({ title: "won", duel: true });
  expect(titles()).toEqual(["b2", "c1"]);
  // It gets stars like any other
  say(a, { type: "score", id: state().now!.song.id, stars: 4 });
  say(a, { type: "skip" });
  expect(state().aux?.board).toMatchObject([{ id: b, stars: 4 }]);
});

test("a Jam from before song duels goes on, and messages are read strictly", () => {
  const { room, ids: [a] } = open("A", "B");
  const saved = JSON.parse(JSON.stringify(room.save()));
  delete saved.duel;
  for (const member of saved.members) delete member.duels;
  const woken = JamRoom.restore(saved);
  woken.gone(a, T);
  woken.tick(T + KEEP_PLACE_MS);
  expect(woken.state().duel).toBeNull();

  const read = (value: unknown) => readClientMessage(JSON.stringify(value));
  expect(read({ type: "join", version: 1, name: "A", duels: true })).toEqual({ type: "join", version: 1, name: "A", duels: true });
  expect(read({ type: "join", version: 1, name: "A", duels: "yes" })).toEqual({ type: "join", version: 1, name: "A" });
  expect(read({ type: "duel", theme: "night", by: [1, 2] })).toEqual({ type: "duel", theme: "night", by: [1, 2] });
  expect(read({ type: "duelPick", song: { ...song("A"), duel: true, by: 3 } })).toEqual({ type: "duelPick", song: song("A") });
  for (const wrong of [
    { type: "duel", theme: "constructor", by: [1, 2] }, { type: "duel", theme: "night", by: [1] }, { type: "duel", theme: "night", by: [1, "2"] }, { type: "duelVote", side: 2 }, { type: "duelPick" },
  ]) expect(read(wrong)).toBeNull();
});

test("themes only ask for what Glint knows", () => {
  const fits = (theme: string, facts: object) => fitsTheme(theme, { title: "Song", durationMs: 200_000, ...facts });
  expect(new Set(DUEL_THEMES.map(themeText)).size).toBe(DUEL_THEMES.length);
  // A song without the detail never fits by accident
  for (const theme of DUEL_THEMES.filter((t) => t !== "word")) expect(fits(theme, {})).toBe(false);
  expect(fits("night", { title: "After MIDNIGHT" })).toBe(true);
  expect([fits("word", { title: "Don't" }), fits("word", { title: "夜" }), fits("word", { title: "Two words" })]).toEqual([true, true, false]);
  expect([fits("number", { title: "99 Songs" }), fits("question", { title: "Why?" })]).toEqual([true, true]);
  expect([fits("short", { durationMs: 149_000 }), fits("short", { durationMs: 150_000 }), fits("long", { durationMs: 361_000 })]).toEqual([true, false, true]);
  expect([1979, 1980, 1989, 1990].map((year) => fits("eighties", { year }))).toEqual([false, true, true, false]);
  expect([fits("fast", { bpm: 150 }), fits("slow", { bpm: 70 }), fits("slow", { bpm: 0 })]).toEqual([true, true, false]);
  expect(themeText("from the future")).toBe("something special");
});

test("two with the same idea don't need a vote, and it plays once", () => {
  const { ids: [a, b, c], say, add, pick, state, titles } = open("A", "B", "C");
  add(a, "Now");
  say(a, { type: "duel", theme: "night", by: [b, c] });
  pick(b, "Night");
  pick(c, "NIGHT");
  expect(state().duel?.phase).toBe("over");
  expect(titles()).toEqual(["Night"]);
});
