import { expect, test } from "bun:test";
import type { LocalTrack } from "../src/lib/local/types";
import { LocalQueue } from "../src/lib/local/localQueue";
import { CHAT_COMMANDS, chatLink } from "../src/lib/stream/links";
import { checkGuestSong, checkRequest, DEFAULT_RULES, findSong, followQueue, isBlocked, lastRequestOf, placeInQueue, readRules, type RequestContext, requesterOf, sayRequests, shownRequests, type SongRequest } from "../src/lib/stream/requests";
import { endSession, readSessions, songsAsCsv, songsAsText, songsPlayed, startSession } from "../src/lib/stream/session";

const song = (title: string, artist = "Artist", x: Partial<LocalTrack> = {}): LocalTrack => ({
  path: `/Private/${artist}/${title}.mp3`, title, artist, album: "Album", durationMs: 200_000, ...x,
});
const more = song("One More Time", "Daft Punk");
const live = song("One More Time (Live)", "Daft Punk");
const phone = song("Phone", "Someone");
const dont = song("Don't Stop Me Now", "Queen", { genre: "Rock" });
const joga = song("Jóga", "Björk");
const japanese = song("夜に駆ける", "YOASOBI");
const long = song("Echoes", "Pink Floyd", { durationMs: 23 * 60_000 });
const tracks = [live, more, phone, dont, joga, japanese, long];

test("finds the song people mean", () => {
  for (const text of ["one more time", "Daft Punk - One More Time", "one more time by daft punk", "ONE MORE TIME daft"]) expect(findSong(tracks, text)).toBe(more);
  expect(findSong(tracks, "one more time live")).toBe(live);
  expect(findSong(tracks, "dont stop me now")).toBe(dont);
  expect(findSong(tracks, "play joga by bjork")).toBe(joga);
  expect(findSong(tracks, "駆ける")).toBe(japanese);
  expect(findSong(tracks, "daft punk")).toBe("title");
  // Not a part of a word, and not a genre
  expect(findSong(tracks, "hone")).toBeNull();
  expect(findSong(tracks, "rock")).toBeNull();
  for (const text of ["", " - ", "nothing like it"]) expect(findSong(tracks, text)).toBeNull();
});

test("blocks songs and artists, also as guests", () => {
  const guest = song("Get Lucky", "Daft Punk feat. Pharrell Williams");
  expect(["daft punk", "Pharrell Williams", "GET LUCKY", "\n\nget lucky \n"].map((b) => isBlocked(guest, b))).toEqual([true, true, true, true]);
  expect(["", "\n", "Lucky", "Daft", "Punk Pharrell"].map((b) => isBlocked(guest, b))).toEqual([false, false, false, true, false]);
});

const waiting = (user: string, track: LocalTrack, state: SongRequest["state"] = "waiting"): SongRequest => ({ id: `${user} ${track.title}`, user, track, state, queued: state === "asking" ? undefined : track });
const context = (x: Partial<RequestContext> = {}): RequestContext => ({
  rules: { ...DEFAULT_RULES, on: true }, requests: [], library: { tracks, loading: false }, localActive: true, playing: null, history: [], ...x,
});
const say = (text: string, x: Partial<RequestContext> = {}, user = "Bob") => {
  const answer = checkRequest(user, text, context(x));
  return "say" in answer ? answer.say : `ok ${answer.track.title}`;
};

test("takes requests only when it can and may", () => {
  const rules = { ...DEFAULT_RULES, on: true };
  expect(say("one more time")).toBe("ok One More Time");
  expect(say("one more time", { rules: DEFAULT_RULES })).toContain("off");
  expect(say("one more time", { localActive: false })).toContain("Glint's library");
  expect(say("one more time", {}, "")).toContain("viewer's name");
  expect(say("one more time", { library: { tracks: [], loading: true } })).toContain("loading");
  expect(say("https://open.spotify.com/track/x")).toContain("Links");
  expect(say("echoes")).toContain("too long");
  expect(say("echoes", { rules: { ...rules, maxMinutes: 0 } })).toBe("ok Echoes");
  expect(say("one more time", { rules: { ...rules, blocked: "Daft Punk" } })).toBe("That song can't be requested.");
  // What a viewer wrote never comes back in the streamer's name
  expect(say("rude words")).not.toContain("rude");
});

test("limits requests for each viewer and in total", () => {
  const rules = { ...DEFAULT_RULES, on: true, perViewer: 1, most: 2 };
  expect(say("one more time", { rules, requests: [waiting("bob", joga)] })).toContain("already have");
  expect(say("one more time", { rules, requests: [waiting("bob", joga, "asking")] })).toContain("already have");
  // The one that plays isn't waiting anymore
  expect(say("one more time", { rules, requests: [waiting("bob", joga, "playing")] })).toBe("ok One More Time");
  expect(say("one more time", { rules, requests: [waiting("a", joga), waiting("b", phone)] })).toContain("full");
  expect(say("one more time", { rules, requests: [waiting("a", { ...more })] })).toContain("already requested");
});

test("takes songs from party guests only into Up next", () => {
  const guest = (track: LocalTrack, x: Partial<RequestContext> = {}) => {
    const answer = checkGuestSong(track, context({ rules: DEFAULT_RULES, ...x }));
    return "say" in answer ? answer.say : `ok ${answer.track.title}`;
  };
  // Without the requests from chat, of any length and again
  expect(guest(long)).toBe("ok Echoes");
  expect(guest(more, { playing: more })).toBe("ok One More Time");
  // It would start by itself and stop another app
  expect(guest(more, { localActive: false })).toContain("only be added while");
  expect(guest(more, { requests: [waiting("a", { ...more })] })).toContain("already requested");
  expect(guest(more, { requests: Array.from({ length: 50 }, (_, i) => waiting("a", song(`${i}`))) })).toContain("A lot of songs");
  // The host's own rules count too while they're on
  const rules = { ...DEFAULT_RULES, on: true, blocked: "Daft Punk" };
  expect(guest(more, { rules })).toBe("That song can't be requested.");
  expect(guest(long, { rules })).toContain("too long");
  expect(guest(more, { rules: { ...rules, on: false } })).toBe("ok One More Time");
});

test("keeps songs from coming back too soon", () => {
  const rules = { ...DEFAULT_RULES, on: true, noRepeat: 2 };
  const played = (...titles: string[]) => titles.map((name) => ({ name, artist: name === "One More Time" ? "Daft Punk" : "X" }));
  expect(say("one more time", { rules, history: played("One More Time", "B") })).toContain("short while ago");
  expect(say("one more time", { rules, history: played("One More Time", "B", "C") })).toBe("ok One More Time");
  expect(say("one more time", { rules, playing: more })).toContain("playing right now");
  expect(say("one more time", { rules: { ...rules, noRepeat: 0 }, playing: more, history: played("One More Time") })).toBe("ok One More Time");
});

test("requests play in the order they came, before the rest of the queue", () => {
  const queue = new LocalQueue<LocalTrack>();
  queue.load([song("Now"), song("A"), song("B")], 0);
  let requests: SongRequest[] = [];
  for (const [user, track] of [["x", more], ["y", joga], ["x", phone]] as const) {
    // The same steps as in streamStore.ts
    const at = placeInQueue(requests, queue.upcoming);
    const queued = { ...track };
    queue.playNext([queued]);
    if (at > 0) queue.move(0, at);
    requests = followQueue([...requests, { id: track.title, user, track, state: "waiting", queued }], [queue.current!, ...queue.upcoming]);
  }
  expect(queue.upcoming.map((t) => t.title)).toEqual(["One More Time", "Jóga", "Phone", "A", "B"]);
  expect(sayRequests(requests)).toBe("Requests: 1. One More Time (x), 2. Jóga (y), 3. Phone (x)");
  expect(lastRequestOf(requests, "X")?.track).toBe(phone);

  const look = () => followQueue(requests, [queue.current!, ...queue.upcoming]);
  expect(look()).toBe(requests);
  queue.next();
  requests = look();
  expect(requests.map((r) => r.state)).toEqual(["playing", "waiting", "waiting"]);
  // The streamer took one out, and the first one is over
  queue.removeAt(1);
  queue.next();
  requests = look();
  expect(requests.map((r) => [r.track.title, r.state])).toEqual([["Jóga", "playing"]]);
  expect(lastRequestOf(requests, "y")).toBeUndefined();
  expect(lastRequestOf([waiting("", joga)], "")).toBeUndefined();
  // Another app plays, so there's no queue. Ones to accept stay.
  expect(followQueue([...requests, waiting("z", more, "asking")], []).map((r) => r.user)).toEqual(["z"]);
});

test("a long list of requests still fits in a chat message", () => {
  const many = Array.from({ length: 30 }, (_, i) => waiting(`viewer${i}`, song(`Quite a long song title ${i}`)));
  const said = sayRequests(many);
  expect(said.length).toBeLessThanOrEqual(200);
  expect(said).toMatch(/, and \d+ more$/);
  expect(sayRequests([waiting("a", joga, "asking")])).toContain("No songs");
});

test("saved rules are checked", () => {
  expect(readRules(null)).toEqual(DEFAULT_RULES);
  expect(readRules({ on: 1, perViewer: 99, most: "4", maxMinutes: -3, noRepeat: NaN, blocked: 5 })).toEqual({ ...DEFAULT_RULES, perViewer: 10, maxMinutes: 0 });
});

test("lists the songs of a stream with their times", () => {
  const play = (name: string, playedAt: number, listenedMs = 60_000) => ({ trackId: name, name, artist: "Artist", durationMs: 200_000, listenedMs, playedAt });
  const start = 10_000_000;
  const history = [play("Before", start - 500_000), play("Already on", start - 30_000), play("A\nB", start + 90_000), play("Late", start + 3_723_000), play("After", start + 9_000_000)];
  const [running] = startSession([], start);
  expect(songsPlayed(running, history)).toHaveLength(4);
  const [over] = endSession([running], start + 8_000_000);
  const songs = songsPlayed(over, history);
  expect(songsAsText(songs)).toBe("0:00 Artist - Already on\n1:30 Artist - A B\n1:02:03 Artist - Late");
  // Starting again ends the one that was forgotten
  expect(startSession([running], start + 5).map((s) => s.endedAt)).toEqual([null, start + 5]);
  expect(readSessions([{ startedAt: 1, endedAt: null }, { startedAt: "x" }, null, { startedAt: 1 }])).toEqual([{ startedAt: 1, endedAt: null }]);
});

test("a song's name can't become a formula in a spreadsheet", () => {
  const csv = songsAsCsv([{ title: '=HYPERLINK("x")', artist: "A, B", playedAt: 0, atMs: 5000 }]);
  expect(csv).toBe('\uFEFFTime in stream,Played at,Title,Artist\r\n0:05,1970-01-01T00:00:00.000Z,"\'=HYPERLINK(""x"")","A, B"\r\n');
});

test("links end with the viewer's name, which the server relies on", () => {
  const link = (id: string, tool: "streamerbot" | "other") => chatLink("http://127.0.0.1:4190", "KEY", CHAT_COMMANDS.find((c) => c.id === id)!, tool);
  expect(link("song", "streamerbot")).toBe("http://127.0.0.1:4190/api/stream/song?key=KEY");
  expect(link("request", "streamerbot")).toBe("http://127.0.0.1:4190/api/stream/request?key=KEY&text=%rawInputUrlEncoded%&user=%userName%");
  expect(link("remove", "other")).toBe("http://127.0.0.1:4190/api/stream/remove?key=KEY&user=VIEWER");
});

test("TVs show who asked for a song, also from a list that's a moment old", () => {
  const song = (title: string) => ({ title, artist: "Someone" });
  const requests = { playing: { user: "ann", ...song("First") }, waiting: [{ user: "bob", ...song("Second") }] };
  expect(requesterOf(requests, song("first "))).toBe("ann");
  expect(requesterOf(requests, song("Second"))).toBe("bob");
  expect(requesterOf(requests, song("Third"))).toBeNull();
  expect(requesterOf({ playing: null, waiting: [] }, song("First"))).toBeNull();
  expect(requesterOf(requests, null)).toBeNull();
});

test("overlays and TVs don't hear about requests that still need a yes", () => {
  const request = (state: SongRequest["state"], user: string) => ({ id: user, user, state, track: { path: "secret.mp3", title: user, artist: "", album: "", durationMs: 1 } });
  const shown = shownRequests([request("playing", "a"), request("waiting", "b"), request("asking", "c")]);
  expect(shown).toEqual({ playing: { user: "a", title: "a", artist: "" }, waiting: [{ user: "b", title: "b", artist: "" }], total: 1 });
});
