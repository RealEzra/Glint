/** Who may do what in a Jam, and the DJ's effects, which everyone hears. */
import { expect, test } from "bun:test";
import { nextStep } from "../src/lib/jam/follow";
import { changesIn, NO_SHARED, readEffects, toSharedEffects, withShared } from "../src/lib/jam/jamEffects";
import { type ClientMessage, djOf, positionAt, readClientMessage, type ServerMessage } from "../src/lib/jam/protocol";
import { JamRoom } from "../src/lib/jam/room";
import { NO_EFFECTS } from "../src/lib/local/effects";
import { DEFAULT_GATE } from "../src/lib/local/gate";

const T = 1_000_000;
const song = (title: string, durationMs = 200_000) => ({ title, artist: "Someone", album: "", durationMs });

function open(...names: string[]) {
  const room = JamRoom.create("ABCD2345", T);
  const ids = names.map((name) => room.join({ type: "join", version: 1, name }, T) as number);
  room.take(T);
  const say = (id: number, message: ClientMessage, now = T): ServerMessage[] => {
    // Through the same checks as on the server
    const read = readClientMessage(JSON.stringify(message));
    expect(read).toEqual(message);
    room.handle(id, read!, now);
    return room.take(now).flatMap((out) => ("message" in out ? [out.message] : []));
  };
  const refused = (id: number, message: ClientMessage) => say(id, message).some((m) => m.type === "refused");
  return { room, ids, say, refused, dj: () => djOf(room.state()), role: (id: number) => room.state().members.find((m) => m.id === id)?.role };
}

test("the host is the DJ until someone else gets the role, and there's only one", () => {
  const { ids: [a, b, c], say, refused, dj, role, room } = open("A", "B", "C");
  expect(dj()).toBe(a);
  expect(refused(b, { type: "role", member: b, role: "dj" })).toBe(true);
  say(a, { type: "role", member: b, role: "dj" });
  expect(dj()).toBe(b);
  say(a, { type: "role", member: c, role: "dj" });
  expect([dj(), role(b)]).toEqual([c, undefined]);
  // Only the DJ then, not even the host
  expect(refused(a, { type: "effects", change: { reverb: 0.5 } })).toBe(true);
  expect(refused(c, { type: "effects", change: { reverb: 0.5 } })).toBe(false);
  // Someone who's gone can't be the DJ, and has the role again once they're back
  room.gone(c, T);
  expect(dj()).toBe(a);
  say(a, { type: "role", member: a, role: "dj" });
  expect(dj()).toBe(a);
});

test("in turns, the DJ is whoever's song plays", () => {
  const { ids: [a, b], say, dj } = open("A", "B");
  say(a, { type: "settings", change: { turns: true } });
  expect(dj()).toBe(a);
  say(b, { type: "add", song: song("B's"), positionMs: 0 });
  expect(dj()).toBe(b);
  say(a, { type: "role", member: a, role: "dj" });
  expect(dj()).toBe(a);
});

test("anyone may change the effects when the host or the DJ says so", () => {
  const { ids: [a, b, c], say, refused, room } = open("A", "B", "C");
  say(a, { type: "role", member: b, role: "dj" });
  expect(refused(c, { type: "settings", change: { everyoneEffects: true } })).toBe(true);
  // The DJ shares the effects, and nothing else
  expect(refused(b, { type: "settings", change: { everyoneEffects: true, locked: true } })).toBe(true);
  expect(refused(b, { type: "settings", change: { everyoneEffects: true } })).toBe(false);
  say(c, { type: "effects", change: { echo: 0.4 } });
  say(a, { type: "effects", change: { filter: -0.5 } });
  expect(room.state().effects).toEqual({ on: { echo: 0.4, filter: -0.5 }, held: null });
});

test("a co-host has the music and the queue, and a listener adds nothing", () => {
  const { ids: [a, b, c], say, refused, room } = open("A", "B", "C");
  say(a, { type: "role", member: b, role: "cohost" });
  say(a, { type: "role", member: c, role: "listener" });
  say(a, { type: "settings", change: { hostAdds: true } });
  for (const title of ["1", "2", "3"]) expect(refused(b, { type: "add", song: song(title), positionMs: 0 })).toBe(false);
  expect(refused(b, { type: "move", id: room.state().queue[1].id, to: 0 })).toBe(false);
  expect(refused(b, { type: "playing", on: false })).toBe(false);
  for (const not of [{ type: "settings", change: { locked: true } }, { type: "kick", member: c }, { type: "end" }, { type: "effects", change: { echo: 1 } }] as const) expect(refused(b, not)).toBe(true);
  say(a, { type: "settings", change: { hostAdds: false } });
  expect(refused(c, { type: "add", song: song("no"), positionMs: 0 })).toBe(true);
  expect(refused(c, { type: "vote", on: true })).toBe(false);
  // A new host needs no role
  say(a, { type: "host", member: b });
  expect(room.state().members.find((m) => m.id === b)?.role).toBeUndefined();
});

test("the song's clock runs at the DJ's tempo, and the next song starts on time", () => {
  const { ids: [a], say, room } = open("A");
  say(a, { type: "add", song: song("1", 100_000), positionMs: 1000 });
  say(a, { type: "add", song: song("2", 100_000), positionMs: 0 });
  say(a, { type: "effects", change: { tempo: 1.25 } }, T + 19_000);
  const { now } = room.state();
  expect(now).toMatchObject({ rate: 1.25, positionMs: 20_000, at: T + 19_000 });
  expect(positionAt(now!, T + 29_000)).toBe(32_500);
  // 80 seconds are left, which take 64
  room.tick(T + 19_000 + 63_900);
  expect(room.state().now?.song.title).toBe("1");
  room.tick(T + 19_000 + 64_100);
  expect(room.state().now).toMatchObject({ song: { title: "2" }, rate: 1.25 });
  say(a, { type: "effects", change: { tempo: 1 } }, T + 90_000);
  expect(room.state().now?.rate).toBe(1);
});

test("what someone holds is let go when they leave, and the song goes on from where it was turned back to", () => {
  const { ids: [a, b], say, room } = open("A", "B");
  say(a, { type: "add", song: song("1"), positionMs: 30_000 });
  say(a, { type: "hold", effect: "rewind" }, T + 10_000);
  expect(room.state().effects?.held).toEqual({ by: a, effect: "rewind" });
  // Nobody else can let it go
  say(b, { type: "hold", effect: null, positionMs: 0 }, T + 11_000);
  expect(room.state().effects?.held?.by).toBe(a);
  say(a, { type: "hold", effect: null, positionMs: 36_000 }, T + 12_000);
  expect(room.state().now).toMatchObject({ positionMs: 36_000, at: T + 12_000 });
  // Not a way to jump ahead
  say(a, { type: "hold", effect: "tape-stop" }, T + 12_000);
  say(a, { type: "hold", effect: null, positionMs: 190_000 }, T + 13_000);
  expect(room.state().now?.positionMs).toBe(37_000);
  say(a, { type: "hold", effect: "underwater" }, T + 14_000);
  say(a, { type: "hold", effect: null, positionMs: 0 }, T + 15_000);
  expect(room.state().now?.positionMs).toBe(37_000);
  say(a, { type: "hold", effect: "stutter" }, T + 16_000);
  room.gone(a, T + 17_000);
  expect(room.state().effects?.held).toBeNull();
});

test("effects from others are checked", () => {
  expect(readEffects({ reverb: 0.5, gate: DEFAULT_GATE, mood: "8d", walk: { x: 1 } })).toEqual({ reverb: 0.5, gate: DEFAULT_GATE, mood: "8d" });
  for (const wrong of [null, {}, { reverb: 2 }, { tempo: 0 }, { tempo: NaN }, { pitch: "1" }, { cutBass: 1 }, { gate: { steps: [] } }, { mood: "x" }, { walk: null }]) expect(readEffects(wrong)).toBeNull();
  for (const wrong of [{ type: "hold", effect: "loop" }, { type: "hold" }, { type: "hold", effect: null, positionMs: -1 }, { type: "role", member: 1 }, { type: "role", member: 1, role: "host" }]) {
    expect(readClientMessage(JSON.stringify(wrong))).toBeNull();
  }
});

test("a Jam from before this goes on", () => {
  const { room, ids: [a] } = open("A");
  const saved = JSON.parse(JSON.stringify(room.save()));
  delete saved.settings.everyoneEffects;
  const again = JamRoom.restore(saved);
  expect(again.state()).toMatchObject({ settings: { everyoneEffects: false }, effects: { on: {}, held: null } });
  again.handle(a, { type: "effects", change: { echo: 1 } }, T);
  expect(again.state().effects?.on).toEqual({ echo: 1 });
});

test("everyone hears the same speed, whatever their own is, and keeps what isn't shared", () => {
  const dj = toSharedEffects({ effects: { ...NO_EFFECTS, tempo: 1.25, reverb: 0.3 }, mood: "nightcore" }, 1.2);
  expect(dj).toMatchObject({ tempo: 1.5, mood: "nightcore" });
  const own = { ...NO_EFFECTS, lessVocals: 0.8 };
  for (const speed of [1, 1.1, 0.7, 2]) {
    const heard = withShared(own, dj, speed);
    expect(heard.effects).toMatchObject({ lessVocals: 0.8, reverb: 0.3 });
    expect(heard.effects.tempo * speed).toBeCloseTo(1.5, 6);
    // Nothing goes back and forth between two computers
    expect(changesIn(dj, toSharedEffects(heard, speed))).toEqual({});
  }
  expect(changesIn(NO_SHARED, toSharedEffects({ effects: NO_EFFECTS, mood: null }, 1))).toEqual({});
});

test("a player at the DJ's speed is kept in place, and one at another speed is left alone", () => {
  const look = (speed: number, rate?: number) =>
    nextStep({ room: { playing: true, positionMs: 50_000, rate }, mine: { playing: true, positionMs: 20_000, durationMs: 200_000, speed }, now: 100_000, toldAt: 0, settled: true, fixedAt: 0, misses: 0 });
  expect([look(1.25, 1.25), look(1), look(1, 1.25), look(1.25)]).toEqual(["seek", "seek", "ok", "ok"]);
});
