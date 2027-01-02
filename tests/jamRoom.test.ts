import { expect, test } from "bun:test";
import { type ClientMessage, cleanText, type JamEntry, type JamState, MAX_MEMBERS, MAX_NAME, newCode, positionAt, readClientMessage, readCode, readSong, showCode } from "../src/lib/jam/protocol";
import { EMPTY_MS, HOST_AWAY_MS, JamRoom, KEEP_PLACE_MS, MAX_AGE_MS, takeTurns, votesNeeded } from "../src/lib/jam/room";
import { whoIsNext } from "../src/lib/jam/turns";

const T = 1_000_000;
const song = (title: string, durationMs = 200_000) => ({ title, artist: "Someone", album: "", durationMs });

/** A room, with the token of everyone who joined. */
function open(...names: string[]) {
  const room = JamRoom.create("ABCD2345", T);
  const tokens: string[] = [];
  const join = (name: string, token?: string, now = T) => {
    const id = room.join({ type: "join", version: 1, name, token }, now);
    for (const out of room.take(now)) if ("message" in out && out.message.type === "welcome") tokens.push(out.message.token);
    return id as number;
  };
  const ids = names.map((name) => join(name));
  const say = (id: number, message: ClientMessage, now = T) => {
    room.handle(id, message, now);
    return room.take(now);
  };
  const add = (id: number, title: string, now = T, durationMs?: number) => say(id, { type: "add", song: song(title, durationMs), positionMs: 0 }, now);
  const titles = () => room.state().queue.map((s) => s.title);
  return { room, ids, tokens, join, say, add, titles, state: (): JamState => room.state() };
}

test("codes are easy to read out, and links and sloppy typing work", () => {
  for (let i = 0; i < 200; i++) expect(newCode()).toMatch(/^[2-9A-HJ-NP-Z]{8}$/);
  expect(showCode("ABCD2345")).toBe("ABCD-2345");
  for (const typed of ["ABCD2345", " abcd-2345 ", "abcd 2345", "https://glintmedia.app/jam/ABCD-2345", "glintmedia.app/jam/abcd2345?x=1", "Join me: https://glintmedia.app/jam/ABCD-2345 now"]) {
    expect(readCode(typed)).toBe("ABCD2345");
  }
  for (const typed of ["", "ABCD", "ABCD-234O", "https://glintmedia.app/looks", "ABCD23456"]) expect(readCode(typed)).toBeNull();
});

test("text from others is one short line without tricks", () => {
  expect(cleanText("  a\n\tb\u0000c  ", 50)).toBe("a b c");
  // Turned around, or invisible
  expect(cleanText("\u202Eevil\u2066\u200B", 50)).toBe("evil");
  expect([...cleanText("e" + "\u0301".repeat(500), 50)].length).toBeLessThan(8);
  expect([...cleanText("😀".repeat(500), 24)].length).toBe(24);
  expect(cleanText(5, 50)).toBe("");
});

test("only what's needed of a song gets through", () => {
  const cover = "https://i.scdn.co/image/ab67616d00001e02ff9ca10b55ce82ae553c8228";
  expect(readSong({ ...song("A"), path: "C:\\Music\\a.mp3", cover, spotify: "4uLU6hMCjMI75M1A2tKUQC" })).toEqual({ ...song("A"), cover, spotify: "4uLU6hMCjMI75M1A2tKUQC" });
  for (const private_ of ["data:image/png;base64,AA", "http://127.0.0.1/a.png", "https://evil.example/image/ab67616d00001e02ff9ca10b55ce82ae553c8228", "https://i.scdn.co/image/../x"]) {
    expect(readSong({ ...song("A"), cover: private_ })).toEqual(song("A"));
  }
  expect(readSong({ ...song("A"), spotify: "javascript:alert(1)" })).toEqual(song("A"));
  for (const wrong of [null, "A", {}, song(""), song("A", 0), song("A", NaN), song("A", 1e12), { ...song("A"), durationMs: "9000" }]) expect(readSong(wrong)).toBeNull();
});

test("messages are taken apart strictly", () => {
  const read = (value: unknown) => readClientMessage(JSON.stringify(value));
  expect(read({ type: "join", version: 1, name: " Sam ", extra: 1 })).toEqual({ type: "join", version: 1, name: "Sam" });
  expect(read({ type: "add", song: song("A") })).toEqual({ type: "add", song: song("A"), positionMs: 0 });
  expect(read({ type: "settings", change: { locked: true, admin: true } })).toEqual({ type: "settings", change: { locked: true } });
  for (const wrong of [
    null, 1, "x", [], {}, { type: "nope" }, { type: "constructor" }, { type: "join", version: 1, name: "  " }, { type: "join", version: 1, name: "A", token: "x" },
    { type: "seek", positionMs: -1 }, { type: "seek", positionMs: "1" }, { type: "react", reaction: "<b>" }, { type: "settings", change: { locked: "yes" } },
    { type: "settings", change: {} }, { type: "move", id: 1, to: 1.5 }, { type: "kick" }, { type: "has", id: 1, has: "maybe" }, { type: "playing", on: 1 },
  ]) expect(read(wrong)).toBeNull();
  expect(readClientMessage("{")).toBeNull();
  expect(readClientMessage(new Uint8Array(4))).toBeNull();
  expect(readClientMessage(JSON.stringify({ type: "skip", pad: "x".repeat(5000) }))).toBeNull();
});

test("the first person is the host, and tokens stay private", () => {
  const { room, state, tokens, ids } = open("Sam", "sam", "x".repeat(60));
  expect(state().host).toBe(ids[0]);
  expect(state().members.map((m) => m.name)).toEqual(["Sam", "sam (2)", "x".repeat(MAX_NAME)]);
  expect(new Set(tokens).size).toBe(3);
  for (const token of tokens) expect(JSON.stringify(state())).not.toContain(token);
  expect(readClientMessage(JSON.stringify({ type: "join", version: 1, name: "x".repeat(60) }))).toMatchObject({ name: "x".repeat(MAX_NAME) });
  expect(room.join({ type: "join", version: 2, name: "New" }, T)).toBe("outdated");
});

test("a Jam holds so many people, and a locked one nobody new", () => {
  const { room, join, say, ids, tokens } = open(...Array.from({ length: MAX_MEMBERS }, (_, i) => `P${i}`));
  expect(room.join({ type: "join", version: 1, name: "Late" }, T)).toBe("full");
  say(ids[5], { type: "leave" });
  say(ids[0], { type: "settings", change: { locked: true } });
  expect(room.join({ type: "join", version: 1, name: "Late" }, T)).toBe("locked");
  // Someone who was in it can still come back
  room.gone(ids[1], T);
  expect(join("P1", tokens[1])).toBe(ids[1]);
});

test("songs play one after another on the server's clock", () => {
  const { room, ids: [a, b], add, state, titles, say } = open("A", "B");
  add(a, "One");
  add(b, "Two");
  add(a, "Three");
  expect(state().now?.song).toMatchObject({ title: "One", by: a, byName: "A" });
  expect(titles()).toEqual(["Two", "Three"]);
  const { at } = state().now!;
  expect(positionAt(state().now!, T)).toBe(0);
  expect(positionAt(state().now!, at + 5000)).toBe(5000);
  expect(room.wakeAt()).toBe(at + 200_000);
  room.tick(at + 199_999);
  expect(state().now?.song.title).toBe("One");
  room.tick(at + 200_000);
  expect(state().now?.song.title).toBe("Two");

  say(a, { type: "playing", on: false }, at + 260_000);
  const stopped = positionAt(state().now!, at + 999_000);
  expect(stopped).toBeGreaterThan(58_000);
  room.tick(at + 900_000);
  expect(state().now).toMatchObject({ playing: false, positionMs: stopped });
  say(a, { type: "seek", positionMs: 100_000 }, at + 900_000);
  say(a, { type: "playing", on: true }, at + 900_000);
  expect(positionAt(state().now!, at + 901_000)).toBe(101_000);
  // The server slept through the end of both songs
  room.tick(at + 5_000_000);
  expect(state()).toMatchObject({ now: null, queue: [] });
});

test("the song that was playing goes on where it was", () => {
  const { say, ids: [a], state } = open("A");
  say(a, { type: "add", song: song("Mine"), positionMs: 65_000 });
  expect(positionAt(state().now!, T + 1000)).toBe(66_000);
});

test("only the host controls it, unless everyone may", () => {
  const { say, add, ids: [a, b], state, titles } = open("A", "B");
  add(a, "One");
  add(a, "Two");
  add(b, "Three");
  const { queue: [two, three] } = state();
  const refused = [{ to: b, message: { type: "refused" as const, why: "not-allowed" as const } }];
  for (const message of [
    { type: "skip" }, { type: "playing", on: false }, { type: "seek", positionMs: 5 }, { type: "playNow", id: three.id }, { type: "remove", id: two.id }, { type: "end" },
    { type: "move", id: three.id, to: 0 }, { type: "settings", change: { locked: true } }, { type: "host", member: b }, { type: "kick", member: a },
  ] as ClientMessage[]) expect(say(b, message)).toEqual(refused);

  say(a, { type: "move", id: three.id, to: 0 });
  expect(titles()).toEqual(["Three", "Two"]);
  say(b, { type: "remove", id: three.id });
  expect(titles()).toEqual(["Two"]);
  say(a, { type: "settings", change: { everyoneControls: true, hostAdds: true } });
  say(b, { type: "playing", on: false });
  expect(state().now?.playing).toBe(false);
  expect(add(b, "Four")).toEqual(refused);
  say(a, { type: "host", member: b });
  expect(state().host).toBe(b);
});

test("more than half have to vote to skip", () => {
  expect([1, 2, 3, 4, 5, 16].map(votesNeeded)).toEqual([1, 2, 2, 3, 3, 9]);
  const { room, say, add, ids: [a, b, c, d], state } = open("A", "B", "C", "D");
  add(a, "One");
  add(a, "Two");
  add(a, "Three");
  say(b, { type: "vote", on: true });
  say(b, { type: "vote", on: true });
  say(c, { type: "vote", on: true });
  expect(state()).toMatchObject({ votes: [b, c], votesNeeded: 3, now: { song: { title: "One" } } });
  say(c, { type: "vote", on: false });
  say(c, { type: "vote", on: true });
  // Two of three are enough once someone's gone
  room.gone(d, T);
  expect(state()).toMatchObject({ votes: [], votesNeeded: 2, now: { song: { title: "Two" } } });
});

test("DJs take turns, starting after the last one", () => {
  const entry = (id: number, by: number) => ({ id, by }) as JamEntry;
  const ids = (songs: JamEntry[]) => songs.map((s) => s.id);
  const queue = [entry(1, 10), entry(2, 10), entry(3, 10), entry(4, 20), entry(5, 30), entry(6, 20), entry(7, 99)];
  expect(ids(takeTurns(queue, [10, 20, 30], null))).toEqual([1, 4, 5, 2, 6, 3, 7]);
  expect(ids(takeTurns(queue, [10, 20, 30], 10))).toEqual([4, 5, 1, 6, 2, 3, 7]);
  expect(ids(takeTurns(queue, [10, 20, 30], 30))).toEqual([1, 4, 5, 2, 6, 3, 7]);

  const { say, add, ids: [a, b], titles, state } = open("A", "B");
  for (const title of ["a1", "a2", "a3"]) add(a, title);
  add(b, "b1");
  say(a, { type: "settings", change: { turns: true, hostAdds: true } });
  expect(state().settings).toMatchObject({ turns: true, hostAdds: false });
  expect(titles()).toEqual(["b1", "a2", "a3"]);
  say(a, { type: "skip" });
  expect(state().now?.song.title).toBe("b1");
  add(b, "b2");
  expect(titles()).toEqual(["a2", "b2", "a3"]);
});

test("a lost connection keeps its place for a while, and the host is replaced sooner", () => {
  const { room, ids: [a, b], tokens, join, add, state } = open("A", "B");
  add(a, "One", T, 3_600_000);
  room.gone(a, T);
  expect(state().members[0].here).toBe(false);
  expect(room.wakeAt()).toBe(T + HOST_AWAY_MS);
  room.tick(T + HOST_AWAY_MS - 1);
  expect(state().host).toBe(a);
  room.tick(T + HOST_AWAY_MS);
  expect(state().host).toBe(b);
  expect(join("Someone else", tokens[0], T + 60_000)).toBe(a);
  expect(state()).toMatchObject({ host: b, members: [{ name: "A", here: true }, { name: "B" }] });
  room.gone(a, T + 60_000);
  room.tick(T + 60_000 + KEEP_PLACE_MS);
  expect(state().members.map((m) => m.id)).toEqual([b]);
  // Too late for the place, but it's still the same person
  expect(join("A", tokens[0], T + 400_000)).toBe(a);
  expect(state()).toMatchObject({ host: b, members: [{ id: a }, { id: b }] });
});

test("the next person is the host when the host leaves", () => {
  const { say, ids: [a, b], state } = open("A", "B", "C");
  say(a, { type: "leave" });
  expect(state().host).toBe(b);
});

test("the host can remove someone, with their songs", () => {
  const { say, add, ids: [a, b], state, titles } = open("A", "B");
  add(a, "One");
  add(b, "Rude");
  add(a, "Two");
  const out = say(a, { type: "kick", member: b });
  expect(out).toContainEqual({ close: b, why: "removed" });
  expect(state().members.map((m) => m.id)).toEqual([a]);
  expect(titles()).toEqual(["Two"]);
  expect(say(a, { type: "kick", member: a })).toMatchObject([{ message: { type: "refused" } }]);
});

test("a Jam ends when it's empty, too old, or the host ends it", () => {
  const empty = open("A");
  empty.say(empty.ids[0], { type: "leave" });
  expect(empty.room.wakeAt()).toBe(T + EMPTY_MS);
  empty.room.tick(T + EMPTY_MS - 1);
  expect(empty.room.ended).toBe(false);
  empty.room.tick(T + EMPTY_MS);
  expect(empty.room.ended).toBe(true);

  const old = open("A");
  old.room.tick(T + MAX_AGE_MS);
  expect(old.room.ended).toBe(true);

  const { room, say, ids: [a, b] } = open("A", "B");
  expect(say(a, { type: "end" })).toEqual([{ close: a, why: "ended" }, { close: b, why: "ended" }]);
  expect(room.join({ type: "join", version: 1, name: "C" }, T)).toBe("ended");
});

test("a sleeping room wakes up the same", () => {
  const { room, ids: [a], add, say, state } = open("A", "B");
  add(a, "One");
  add(a, "Two");
  say(a, { type: "settings", change: { turns: true } });
  const woken = JamRoom.restore(JSON.parse(JSON.stringify(room.save())));
  expect(woken.state()).toEqual(state());
  expect(woken.changed).toBe(false);
  expect(woken.wakeAt()).toBe(room.wakeAt());
  woken.handle(a, { type: "react", reaction: "🔥" }, T);
  expect(woken.changed).toBe(false);
});

test("the queue has a limit for each person", () => {
  const { add, say, ids: [a, b], state } = open("A", "B");
  for (let i = 0; i < 31; i++) add(a, `S${i}`);
  expect(state().queue).toHaveLength(30);
  expect(add(a, "More")).toEqual([{ to: a, message: { type: "refused", why: "too-many-songs" } }]);
  add(b, "Mine");
  expect(state().queue).toHaveLength(31);
  // An answer about a song that's over
  say(b, { type: "has", id: 999, has: "yes" });
  expect(state().members[1].has).toBe("looking");
  say(b, { type: "has", id: state().now!.song.id, has: "yes" });
  expect(state().members[1].has).toBe("yes");
});

test("a locked Jam lets people back in who were in it, unless they were removed", () => {
  const { room, ids: [a, b, c, d], tokens, say, state } = open("Host", "Ben", "Cem", "Dee");
  say(a, { type: "settings", change: { locked: true } });
  say(a, { type: "kick", member: d });
  say(c, { type: "leave" });
  // Two laptops are closed for a while
  room.gone(a, T);
  room.gone(b, T);
  const later = T + KEEP_PLACE_MS + 1000;
  room.tick(later);
  expect(state().members).toEqual([]);

  // The server may have slept too
  const woken = JamRoom.restore(JSON.parse(JSON.stringify(room.save())));
  const back = (name: string, token?: string) => woken.join({ type: "join", version: 1, name, token }, later);
  const host = back("Host", tokens[0]);
  expect(woken.state()).toMatchObject({ host, members: [{ name: "Host" }], settings: { locked: true } });
  for (const [name, token] of [["Ben", tokens[1]], ["Cem", tokens[2]]]) expect(back(name, token)).toBeNumber();
  expect(woken.state().members.map((m) => m.name)).toEqual(["Host", "Ben", "Cem"]);
  // It stays the same place if the connection breaks before they hear of it
  expect(back("Host", tokens[0])).toBe(host);
  expect(back("Dee", tokens[3])).toBe("locked");
  expect(back("Eve")).toBe("locked");
  expect(back("Eve", "0".repeat(32))).toBe("locked");
});

test("a Jam from before the last update of the server goes on", () => {
  const { room, ids: [a], tokens, say } = open("Host");
  say(a, { type: "settings", change: { locked: true } });
  const { known: _, ...old } = JSON.parse(JSON.stringify(room.save()));
  const woken = JamRoom.restore(old);
  woken.gone(a, T);
  woken.tick(T + KEEP_PLACE_MS);
  expect(woken.join({ type: "join", version: 1, name: "Host", token: tokens[0] }, T + KEEP_PLACE_MS)).toBeNumber();
});

test("only so many who came and went are remembered", () => {
  const { room, join, say } = open("Host");
  for (let i = 0; i < 200; i++) say(join(`P${i}`), { type: "leave" });
  expect(JSON.stringify(room.save()).length).toBeLessThan(5000);
});

test("pass the aux: one song each, in turn", () => {
  const { ids: [a, b], say, add, titles, state } = open("A", "B");
  add(a, "a1");
  add(a, "a2");
  say(a, { type: "settings", change: { turns: true } });
  say(a, { type: "settings", change: { aux: true } });
  expect(state().settings).toMatchObject({ aux: true, turns: false });
  expect(state().aux).toEqual({ scored: [], board: [], last: null });
  add(b, "b1");
  expect(titles()).toEqual(["b1", "a2"]);
  // Another one is a change of mind
  add(b, "b2");
  expect(titles()).toEqual(["b2", "a2"]);
  say(a, { type: "settings", change: { hostAdds: true } });
  expect(state()).toMatchObject({ aux: null, settings: { aux: false } });
});

test("the others score a song, and hear the result when it's over", () => {
  const { ids: [a, b, c], say, add, state } = open("A", "B", "C");
  say(a, { type: "settings", change: { aux: true } });
  add(a, "a1");
  add(b, "b1");
  const first = state().now!.song.id;
  say(b, { type: "score", id: first, stars: 2 });
  say(b, { type: "score", id: first, stars: 4 });
  say(c, { type: "score", id: first, stars: 5 });
  say(a, { type: "score", id: first, stars: 5 });
  // Who scored is known, but not what they gave
  expect(state().aux).toEqual({ scored: [b, c], board: [], last: null });
  say(a, { type: "skip" });
  expect(state().aux).toEqual({ scored: [], board: [{ id: a, name: "A", songs: 1, stars: 4.5 }], last: { title: "a1", byName: "A", stars: 4.5 } });
  // Too late
  say(c, { type: "score", id: first, stars: 1 });
  expect(state().aux?.scored).toEqual([]);
  say(c, { type: "score", id: state().now!.song.id, stars: 5 });
  // Also when nothing comes after it
  say(a, { type: "skip" });
  expect(state().now).toBeNull();
  expect(state().aux?.board.map((p) => [p.name, p.stars])).toEqual([["B", 5], ["A", 4.5]]);
});

test("only 1 to 5 whole stars count", () => {
  const read = (stars: unknown) => readClientMessage(JSON.stringify({ type: "score", id: 1, stars }));
  expect(read(3)).toEqual({ type: "score", id: 1, stars: 3 });
  for (const wrong of [0, 6, 2.5, "3", null]) expect(read(wrong)).toBeNull();
});

test("a Jam that was saved before there was an aux goes on, and can still pass it", () => {
  const { room, ids: [a], add, state } = open("A");
  add(a, "a1");
  const saved = JSON.parse(JSON.stringify(room.save()));
  delete saved.settings.aux;
  const woken = JamRoom.restore(saved);
  expect(woken.state()).toMatchObject({ aux: null, settings: { aux: false } });
  woken.handle(a, { type: "settings", change: { aux: true } }, T);
  expect(woken.state().aux).not.toBeNull();
  expect(state().members).toHaveLength(1);
});

test("someone who was away for long is still the owner of their songs and stars", () => {
  const { room, ids: [a, b, c], tokens, say, add, state } = open("A", "B", "C");
  say(a, { type: "settings", change: { aux: true } });
  add(b, "b1");
  say(c, { type: "score", id: state().now!.song.id, stars: 4 });
  say(a, { type: "skip" });
  add(b, "b2");
  add(b, "b3");
  say(c, { type: "score", id: state().now!.song.id, stars: 2 });
  say(b, { type: "leave" });
  say(c, { type: "leave" });
  // The server may have slept meanwhile
  const woken = JamRoom.restore(JSON.parse(JSON.stringify(room.save())));
  const back = (name: string, token: string) => woken.join({ type: "join", version: 1, name, token }, T);
  expect(back("C", tokens[2])).toBe(c);
  expect(back("B", tokens[1])).toBe(b);
  expect(woken.state().members.map((m) => m.id)).toEqual([a, b, c]);

  const now = () => woken.state().now!.song;
  woken.handle(b, { type: "score", id: now().id, stars: 5 }, T);
  expect(woken.state().aux?.scored).toEqual([c]);
  // A change of mind, and not a second score or a second song
  woken.handle(c, { type: "score", id: now().id, stars: 3 }, T);
  woken.handle(b, { type: "add", song: song("b4"), positionMs: 0 }, T);
  expect(woken.state().queue.map((s) => s.title)).toEqual(["b4"]);
  woken.handle(b, { type: "remove", id: woken.state().queue[0].id }, T);
  expect(woken.state().queue).toEqual([]);
  woken.handle(a, { type: "skip" }, T);
  expect(woken.state().aux?.board).toEqual([{ id: b, name: "B", songs: 2, stars: 3.5 }]);
});

test("people that an older server remembered by their token alone get in as someone new", () => {
  const { room, ids: [, b], tokens, say } = open("A", "B");
  say(b, { type: "leave" });
  const saved = JSON.parse(JSON.stringify(room.save()));
  saved.known = [tokens[1]];
  saved.settings.locked = true;
  const woken = JamRoom.restore(saved);
  expect(woken.join({ type: "join", version: 1, name: "B", token: tokens[1] }, T)).toBeGreaterThan(b);
  // From then on they keep it
  const again = woken.state().members[1].id;
  woken.handle(again, { type: "leave" }, T);
  expect(woken.join({ type: "join", version: 1, name: "B", token: tokens[1] }, T)).toBe(again);
});

test("two people who skip at the same moment skip one song", () => {
  const { ids: [a, b, c], say, add, state } = open("A", "B", "C");
  say(a, { type: "settings", change: { everyoneControls: true } });
  for (const title of ["One", "Two", "Three", "Four"]) add(a, title);
  const first = state().now!.song.id;
  say(a, { type: "skip", id: first });
  say(b, { type: "skip", id: first }, T + 40);
  expect(state().now?.song.title).toBe("Two");
  // A late vote is for the song that's over
  say(c, { type: "vote", on: true, id: first });
  expect(state().votes).toEqual([]);
  say(c, { type: "vote", on: true, id: state().now!.song.id });
  expect(state().votes).toEqual([c]);
  // Glint up to 0.9.0 doesn't name the song
  say(b, { type: "skip" });
  expect(state().now?.song.title).toBe("Three");
  say(b, { type: "vote", on: true });
  expect(state().votes).toEqual([b]);

  const read = (value: unknown) => readClientMessage(JSON.stringify(value));
  expect(read({ type: "skip", id: 3 })).toEqual({ type: "skip", id: 3 });
  expect(read({ type: "skip" })).toEqual({ type: "skip" });
  expect(read({ type: "vote", on: true, id: 3 })).toEqual({ type: "vote", on: true, id: 3 });
  for (const wrong of [{ type: "skip", id: "3" }, { type: "vote", on: true, id: -1 }]) expect(read(wrong)).toBeNull();
});

test("turns go on from the same place when the one whose song plays leaves", () => {
  const { ids: [a, b, c, d], say, add, titles } = open("A", "B", "C", "D");
  add(c, "c1");
  for (const [id, title] of [[a, "a1"], [b, "b1"], [d, "d1"]] as const) add(id, title);
  say(a, { type: "settings", change: { turns: true } });
  expect(titles()).toEqual(["d1", "a1", "b1"]);
  say(c, { type: "leave" });
  expect(titles()).toEqual(["d1", "a1", "b1"]);
  say(d, { type: "leave" });
  expect(titles()).toEqual(["a1", "b1", "d1"]);
});

test("who is next with the aux, and whether they have picked", () => {
  const { room, ids: [a, b, c], say, add, state } = open("A", "B", "C");
  say(a, { type: "settings", change: { aux: true } });
  add(a, "a1");
  const next = () => {
    const { members, queue, now } = state();
    const found = whoIsNext(members, queue, now!.song.by);
    return found && [found.member.id, found.ready];
  };
  expect(next()).toEqual([b, false]);
  add(c, "c1");
  expect(next()).toEqual([b, false]);
  add(b, "b1");
  expect(next()).toEqual([b, true]);
  say(a, { type: "skip" });
  say(a, { type: "skip" });
  // Around to the first one
  expect([state().now?.song.by, next()]).toEqual([c, [a, false]]);
  room.gone(a, T);
  expect(next()).toEqual([b, false]);
  say(b, { type: "leave" });
  expect(next()).toBeNull();
});
