import { describe, expect, test } from "bun:test";
import { findMemories, memoriesFor } from "../src/lib/foryou/memories";
import { fitMoment, mergeMoments, type Moment, momentAround, readMoments } from "../src/lib/foryou/moments";
import { allAnswers, answerFor, fillWrong, makeChoices, pickCandidates, pickFinish, pickGroup, pickLines, pointsFor, sameAnswer, suggest } from "../src/lib/foryou/quiz";
import { prepareRounds } from "../src/lib/foryou/quizRounds";
import { seeded } from "../src/lib/foryou/random";
import { type ReelMove, type ReelPart, type ReelSeen, type ReelState, startReel, stepReel } from "../src/lib/foryou/reel";
import { arcTarget, djSong, type DjSong, guessEnergy, keyClash, planMinutes, planQueue, rankEnergy, swapSong, tempoClash, wheelName, wheelPlace } from "../src/lib/foryou/smartDj";
import { compareWeeks, isRecapTime, lastFullWeek, mondayOf, recapWeek } from "../src/lib/foryou/weekRecap";
import { type BackupData, createBackup, parseBackup } from "../src/lib/backup/backup";
import { dayOf, startOfDay } from "../src/lib/history/statsRange";
import type { ListeningRecord } from "../src/lib/history/types";
import type { LocalTrack } from "../src/lib/local/types";

const track = (n: number, more: Partial<LocalTrack> = {}): LocalTrack => ({
  path: `/m/${n}.mp3`, title: `Song ${n}`, artist: `Artist ${n % 40}`, album: `Album ${n % 90}`, durationMs: 200_000 + (n % 60) * 1000, ...more,
});
const facts = { favorite: false, plays: 0, last: 0 };
const KEYS = ["Am", "C", "F#m", "8A", "Db", "E", "Gm"];
const GENRES = ["Rock", "Ambient", "House", "Folk", "Pop"];

function library(size: number, known = 1): DjSong[] {
  const random = seeded(7);
  return rankEnergy(Array.from({ length: size }, (_, i) => {
    const has = random() < known;
    return djSong(track(i, { genre: GENRES[i % 5] }), { ...facts, bpm: has ? 70 + Math.floor(random() * 90) : undefined, key: has ? KEYS[i % 7] : undefined, favorite: i % 9 === 0 });
  }));
}

describe("Smart DJ", () => {
  test("keys are read in every common spelling", () => {
    const name = (key: string) => { const place = wheelPlace(key); return place === null ? null : wheelName(place); };
    expect(["C#m", "Db", "8A", "08a", "A minor", "B♭"].map(name)).toEqual(["12A", "3B", "8A", "8A", "8A", "6B"]);
    expect(name("nonsense")).toBeNull();
    expect(wheelPlace(undefined)).toBeNull();
  });

  test("neighbors on the wheel fit, also around its end", () => {
    const clash = (a: string, b: string) => keyClash(wheelPlace(a), wheelPlace(b));
    expect(clash("8A", "8A")).toBe(0);
    expect(clash("12A", "1A")).toBe(clash("8A", "9A"));
    expect(clash("8A", "8B")).toBeLessThan(clash("8A", "10A"));
    expect(clash("8A", "2B")).toBe(1);
    expect(keyClash(null, 3)).toBe(0.5);
  });

  test("half and double tempo count as close", () => {
    expect(tempoClash(120, 120)).toBe(0);
    expect(tempoClash(70, 140)).toBeLessThan(0.2);
    expect(tempoClash(140, 70)).toBeLessThan(0.2);
    expect(tempoClash(120, 160)).toBe(1);
    expect(tempoClash(124, 128)).toBeLessThan(tempoClash(120, 128));
  });

  test("energy comes from the tempo, the genre, or both", () => {
    expect(guessEnergy(null, [])).toBeNull();
    expect(guessEnergy(null, ["ambient"])!).toBeLessThan(guessEnergy(null, ["techno"])!);
    expect(guessEnergy(160, ["ambient"])!).toBeLessThan(guessEnergy(160, ["metal"])!);
  });

  test("a mix has the right length, no song twice, and no artist twice in a row", () => {
    const plan = planQueue(library(800), { arc: "steady", minutes: 60, seed: 3, now: 0 });
    expect(planMinutes(plan)).toBeGreaterThanOrEqual(60);
    expect(planMinutes(plan)).toBeLessThan(66);
    expect(new Set(plan.map((s) => s.name)).size).toBe(plan.length);
    plan.forEach((s, i) => expect(plan.slice(Math.max(0, i - 5), i).some((p) => p.artist === s.artist)).toBe(false));
  });

  test("songs next to each other fit much better than by chance", () => {
    const songs = library(1500);
    const plan = planQueue(songs, { arc: "steady", minutes: 120, seed: 5, now: 0 });
    const average = (list: DjSong[]) => list.slice(1).reduce((sum, s, i) => sum + tempoClash(list[i].bpm, s.bpm) + keyClash(list[i].key, s.key), 0) / (list.length - 1);
    expect(average(plan)).toBeLessThan(average(songs.slice(0, 60)) * 0.35);
  });

  test("the mood rises, falls or stays", () => {
    const part = (plan: DjSong[], from: number, to: number) => {
      const list = plan.slice(Math.floor(plan.length * from), Math.ceil(plan.length * to));
      return list.reduce((sum, s) => sum + s.energy, 0) / list.length;
    };
    const plan = (arc: "build" | "wind" | "steady") => planQueue(library(900), { arc, minutes: 120, seed: 1, now: 0 });
    const up = plan("build");
    expect(part(up, 0.75, 1) - part(up, 0, 0.25)).toBeGreaterThan(0.4);
    const down = plan("wind");
    expect(part(down, 0, 0.25) - part(down, 0.75, 1)).toBeGreaterThan(0.4);
    const even = plan("steady");
    expect(Math.abs(part(even, 0, 0.5) - part(even, 0.5, 1))).toBeLessThan(0.15);
    expect(arcTarget("build", 0, 60, 0.9)).toBe(0.9);
  });

  test("it works without a single tempo, key or genre, and with tiny libraries", () => {
    const bare = rankEnergy(Array.from({ length: 50 }, (_, i) => djSong(track(i), facts)));
    expect(planQueue(bare, { arc: "wave", minutes: 60, seed: 1, now: 0 }).length).toBeGreaterThan(14);
    expect(planQueue([], { arc: "wave", minutes: 60, seed: 1, now: 0 })).toEqual([]);
    expect(planQueue(bare.slice(0, 1), { arc: "build", minutes: 60, seed: 1, now: 0 })).toHaveLength(1);
    const one = bare.slice(0, 6).map((s) => ({ ...s, artist: "same" }));
    expect(planQueue(one, { arc: "build", minutes: 60, seed: 1, now: 0 })).toHaveLength(6);
  });

  test("it begins with the wanted song, artist or genre", () => {
    const songs = library(600);
    expect(planQueue(songs, { arc: "wind", minutes: 30, first: songs[42], seed: 1, now: 0 })[0]).toBe(songs[42]);
    const genre = planQueue(songs, { arc: "steady", minutes: 60, genres: ["house"], genreWanted: true, seed: 1, now: 0 });
    expect(genre.filter((s) => s.genres.includes("house")).length / genre.length).toBeGreaterThan(0.9);
    const artist = planQueue(songs, { arc: "steady", minutes: 60, artist: "artist 3", seed: 1, now: 0 });
    expect(artist.filter((s) => s.artist === "artist 3").length).toBeGreaterThan(3);
  });

  test("missing songs and hour-long mixes stay out, and an endless queue goes on with new songs", () => {
    const songs = [djSong(track(1, { missing: true }), facts), djSong(track(2, { durationMs: 3_600_000 }), facts), ...library(200).slice(10)];
    const first = planQueue(songs, { arc: "wave", minutes: null, seed: 1, now: 0 });
    const more = planQueue(songs, { arc: "wave", minutes: null, seed: 1, now: 0 }, first);
    expect(more.length).toBe(first.length);
    expect(more.some((s) => first.includes(s))).toBe(false);
    expect([...first, ...more].some((s) => s.track.missing || s.track.durationMs > 900_000)).toBe(false);
  });

  test("swapping gives another song that isn't in the mix", () => {
    const songs = library(300);
    const plan = planQueue(songs, { arc: "steady", minutes: 30, seed: 1, now: 0 });
    const other = swapSong(songs, plan, 2, new Set(), 0)!;
    expect(plan).not.toContain(other);
    expect(swapSong(songs, plan, 2, new Set([other.track.path]), 0)).not.toBe(other);
    expect(swapSong(plan, plan, 2, new Set(), 0)).toBeNull();
  });

  test("20,000 songs are quick", () => {
    const songs = library(20_000, 0.6);
    const from = performance.now();
    planQueue(songs, { arc: "wave", minutes: 120, seed: 1, now: 0 });
    expect(performance.now() - from).toBeLessThan(500);
  });
});

describe("moments", () => {
  test("a moment stays inside its song", () => {
    expect(momentAround(60_000, 200_000)).toEqual({ startMs: 50_000, lengthMs: 15_000 });
    expect(momentAround(2_000, 200_000).startMs).toBe(0);
    expect(momentAround(199_000, 200_000)).toEqual({ startMs: 185_000, lengthMs: 15_000 });
    expect(fitMoment(0, 90_000, 0)).toEqual({ startMs: 0, lengthMs: 60_000 });
    expect(fitMoment(500, 15_000, 3_000)).toEqual({ startMs: 0, lengthMs: 3_000 });
  });

  const moment = (id: string, createdAt = 1): Moment => ({ id, path: `/${id}`, title: id, artist: "A", album: "B", durationMs: 200_000, startMs: 1000, lengthMs: 15_000, note: "", createdAt });

  test("damaged ones are left out, and restoring twice changes nothing", () => {
    expect(readMoments([null, 5, { id: "x" }, moment("a"), moment("a"), { ...moment("b"), startMs: "?", lengthMs: 9e9 }])).toEqual([moment("a"), { ...moment("b"), startMs: 0, lengthMs: 60_000 }]);
    expect(readMoments({})).toEqual([]);
    const both = mergeMoments([moment("a", 1)], [moment("b", 2), { ...moment("a", 1), note: "theirs" }]);
    expect(both.map((m) => m.id)).toEqual(["b", "a"]);
    expect(both[1].note).toBe("");
    expect(mergeMoments(both, both)).toBe(both);
  });

  test("they're part of backups", () => {
    const data: BackupData = { settings: null, notes: {}, songLyrics: {}, pinned: [], plays: [], playlists: { favorites: [], playlists: [] }, moments: [moment("a")] };
    expect(parseBackup(createBackup(data, "0.6.0"), "0.6.0").moments).toEqual([moment("a")]);
    expect(parseBackup(createBackup({ ...data, moments: undefined }, "0.5.0"), "0.6.0").moments).toBeUndefined();
  });
});

describe("the reel", () => {
  const parts: ReelPart[] = [{ path: "a", startMs: 60_000, endMs: 75_000 }, { path: "b", startMs: 30_000, endMs: 45_000 }];

  /** A pretend player that a reel controls, in steps of 200 ms. */
  function run(ms: number, change: (player: { path: string | null; at: number; playing: boolean }, now: number) => void = () => {}, loadsFor = 0) {
    const player = { path: "a" as string | null, at: 0, playing: true };
    let state: ReelState = startReel(0);
    const moves: [number, ReelMove][] = [];
    for (let now = 200; now <= ms; now += 200) {
      if (player.playing && now > loadsFor) player.at += 200;
      change(player, now);
      const seen: ReelSeen = { path: player.path, positionMs: player.at, isPlaying: player.playing, speed: 1, at: now };
      const result = stepReel(parts, state, seen);
      state = result.state;
      if (result.move === "wait") continue;
      moves.push([now, result.move]);
      if (result.move === "next") player.path = "b";
      if (result.move === "seek" || result.move === "next") {
        // While a song loads, the player forgets where it was sent
        if (now > loadsFor) player.at = parts[state.index].startMs;
      } else break;
    }
    return { moves: moves.map(([, m]) => m), last: moves[moves.length - 1]?.[0] ?? 0, state };
  }

  test("plays both parts and stops", () => {
    const { moves, last } = run(60_000);
    expect(moves).toEqual(["seek", "next", "finish"]);
    expect(last).toBeGreaterThan(29_000);
    expect(last).toBeLessThan(33_000);
  });

  test("waits for songs that load slowly", () => {
    expect(run(60_000, undefined, 4000).moves.filter((m) => m !== "seek")).toEqual(["next", "finish"]);
  });

  test("pausing only waits", () => {
    const { moves, last } = run(60_000, (p, now) => { p.playing = now < 5000 || now > 20_000; });
    expect(moves[moves.length - 1]).toBe("finish");
    expect(last).toBeGreaterThan(43_000);
  });

  test("skipping goes to the next part", () => {
    const { moves } = run(60_000, (p, now) => { if (now === 6000) { p.path = "b"; p.at = 0; } });
    expect(moves).toEqual(["seek", "seek", "finish"]);
  });

  test("lets go when someone seeks away or plays something else", () => {
    expect(run(60_000, (p, now) => { if (now === 6000) p.at = 150_000; }).moves).toEqual(["seek", "let-go"]);
    expect(run(60_000, (p, now) => { if (now === 8000) p.at = 20_000; }).moves).toEqual(["seek", "let-go"]);
    expect(run(60_000, (p, now) => { if (now === 6000) p.path = "z"; }).moves).toEqual(["seek", "let-go"]);
    expect(run(60_000, (p, now) => { if (now === 6000) p.path = null; }).moves).toEqual(["seek", "let-go"]);
  });

  test("gives up on a song that never loads", () => {
    const { moves, last } = run(60_000, undefined, 60_000);
    expect(moves[moves.length - 1]).toBe("fail");
    expect(last).toBeLessThan(17_000);
  });
});

const today = dayOf(new Date(2026, 5, 17)); // a Wednesday
const at = (daysAgo: number, hour = 12, minute = 0) => new Date(2026, 5, 17 - daysAgo, hour, minute).getTime();
const play = (name: string, artist: string, playedAt: number, listenedMs = 180_000): ListeningRecord => ({ trackId: name, name, artist, durationMs: 180_000, listenedMs, playedAt });
const often = (name: string, artist: string, days: number[], hour?: number) => days.map((d, i) => play(name, artist, at(d, hour, i % 60)));
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("memories", () => {
  test("say nothing without enough history", () => {
    expect(memoriesFor([], today)).toEqual([]);
    expect(memoriesFor(often("New", "N", [1, 2, 3]), today)).toEqual([]);
  });

  test("a year ago today is the same date, and stays the same all day", () => {
    const history = [play("Old", "O", new Date(2025, 5, 17, 20).getTime()), play("Near", "N", new Date(2025, 5, 18, 20).getTime()), play("Older", "P", new Date(2023, 5, 17, 9).getTime())];
    const [memory] = memoriesFor(history, today);
    expect(memory).toMatchObject({ kind: "years-ago" });
    expect(["A year ago today", "3 years ago today"]).toContain(memory.title);
    expect(memory.song.name).toBe(memory.title.startsWith("A") ? "Old" : "Older");
    expect(memoriesFor([...history, play("Now", "X", at(0, 10))], today)).toEqual(memoriesFor(history, today));
  });

  test("an old favorite is only called unheard when it is", () => {
    const history = often("Gold", "G", range(100, 109));
    const rested = (list: ListeningRecord[]) => findMemories(list, today).flat().find((m) => m.kind === "rested");
    expect(rested(history)?.text).toBe("You played this 10 times, but not in the last 3 months.");
    expect(rested(often("Gold", "G", range(61, 70)))?.text).toBe("You played this 10 times, but not in the last month.");
    expect(rested([...history, play("Gold", "G", at(0, 9))])?.title).toBe("Welcome back");
    expect(rested([...history, play("Gold", "G", at(20))])).toBeUndefined();
  });

  test("the first song by an artist needs history from before it", () => {
    const theirs = [...often("First", "Band", [90]), ...often("Hit", "Band", range(50, 62))];
    const first = (list: ListeningRecord[]) => findMemories(list, today).flat().find((m) => m.kind === "first");
    expect(first(theirs)).toBeUndefined();
    expect(first([play("Before", "Z", at(200)), ...theirs])?.song.name).toBe("First");
    expect(first([play("Before", "Z", at(200)), ...theirs])?.text).toContain("13 more plays");
  });

  test("a song of the month has to be the only winner", () => {
    const month = (list: ListeningRecord[]) => findMemories(list, today).flat().find((m) => m.kind === "month");
    const one = often("One", "A", range(70, 75));
    expect(month(one)?.song.name).toBe("One");
    expect(month([...one, ...often("Two", "B", range(70, 75), 9)])).toBeUndefined();
  });

  test("songs for the night are played at night", () => {
    const kinds = (hour: number) => findMemories(often("Moon", "M", range(5, 14), hour), today).flat().map((m) => m.kind);
    expect(kinds(23)).toContain("night");
    expect(kinds(12)).not.toContain("night");
  });
});

describe("the weekly recap", () => {
  const monday = lastFullWeek(today);
  const inWeek = (day: number, hour = 12, minute = 0) => new Date(startOfDay(monday + day)).setHours(hour, minute);

  test("weeks go from Monday to Sunday", () => {
    expect(new Date(startOfDay(monday)).getDay()).toBe(1);
    expect(new Date(startOfDay(monday)).getDate()).toBe(8);
    expect(mondayOf(monday + 6)).toBe(monday);
    expect(mondayOf(monday + 7)).toBe(monday + 7);
    expect([15, 18, 19, 21].map((d) => isRecapTime(dayOf(new Date(2026, 5, d))))).toEqual([true, true, false, false]);
  });

  test("counts only that week, and compares it", () => {
    const history = [
      play("Old", "A", at(60)),
      play("Hit", "A", inWeek(-3)), play("Hit", "A", inWeek(-1, 23, 59)),
      play("Hit", "A", inWeek(0, 0, 0)), play("Hit", "A", inWeek(2)), play("Hit", "A", inWeek(3)),
      play("Fresh", "B", inWeek(5)), play("Fresh", "B", inWeek(6, 23, 59)), play("Once", "C", inWeek(6)),
      play("Late", "D", inWeek(7, 0, 0)),
    ];
    const recap = recapWeek(history, monday)!;
    expect(recap).toMatchObject({ plays: 6, songs: 3, beforeMs: 360_000, totalMs: 1_080_000 });
    expect(recap.topSongs[0].name).toBe("Hit");
    expect(recap.topArtist?.name).toBe("A");
    expect(recap.newFind?.name).toBe("Fresh");
    expect(recap.byDay).toEqual([180_000, 0, 180_000, 180_000, 0, 180_000, 360_000]);
    expect(compareWeeks(recap)).toBe("12 min more than the week before");
    expect(recapWeek([...history].reverse(), monday)?.topSongs[0].name).toBe("Hit");
  });

  test("a new history has no finds, no comparison, and no recap for a few plays", () => {
    const recap = recapWeek(often("X", "A", [0]).concat(range(0, 5).map((d) => play("X", "A", inWeek(d)))), monday)!;
    expect(recap.newFind).toBeNull();
    expect(compareWeeks(recap)).toBeNull();
    expect(recapWeek([play("X", "A", inWeek(1))], monday)).toBeNull();
  });
});

describe("guess the song", () => {
  const tracks = Array.from({ length: 60 }, (_, i) => track(i, { genre: GENRES[i % 5] }));

  test("there are four different answers and one is right", () => {
    for (const mode of ["sound", "lyrics", "cover"] as const) {
      for (let seed = 0; seed < 40; seed++) {
        const choices = makeChoices(tracks[seed], mode, tracks, seeded(seed));
        expect(choices).toHaveLength(4);
        expect(new Set(choices.map((c) => c.label)).size).toBe(4);
        expect(choices.filter((c) => c.key === answerFor(tracks[seed], mode).key)).toHaveLength(1);
        expect(new Set(choices.map((c) => c.track.album)).size).toBe(4);
      }
    }
  });

  test("known songs come up more, and versions of a song only once", () => {
    const same = [track(1, { path: "/x", title: "Song 1" }), ...tracks];
    expect(pickCandidates(same, "sound", () => 0, seeded(1))).toHaveLength(60);
    let known = 0;
    for (let seed = 0; seed < 50; seed++) known += pickCandidates(tracks, "sound", (t) => (t.path < "/m/2" ? 10 : 0), seeded(seed)).slice(0, 10).filter((t) => t.path < "/m/2").length;
    expect(known / 500).toBeGreaterThan(0.4);
  });

  test("lyrics don't give the title away", () => {
    const words = ["Walking down the road", "Blue moon above", "Nothing left to say", "Holding on to you", "Counting every star", "Turn the lights down", "[Chorus]", ""].join("\n");
    for (let seed = 0; seed < 20; seed++) expect(pickLines(words, "Blue Moon (Live)", seeded(seed))!.join(" ")).not.toContain("Blue moon");
    expect(pickLines("Hey you there\nHey you there\nHey you there\nHey you there", "Hey", seeded(1))).toEqual(Array(4).fill("♪ ♪ ♪"));
    expect(pickLines("One line only", "X", seeded(1))).toBeNull();
    const four = (line: string) => [line, "Nothing to see", "Don't look at me", "Only a T here"].join("\n");
    for (const guest of ["Crazy in Love feat. Jay-Z", "Crazy in Love ft. Jay-Z", "Crazy In Love Featuring JAY-Z", "Crazy in Love - Remastered", "Crazy in Love – Live"]) {
      expect(pickLines(four("Got me so crazy in love"), guest, seeded(1))![0]).toBe("♪ ♪ ♪");
    }
    expect(pickLines(four("In my T-shirt"), "T-Shirt", seeded(1))).toEqual(["♪ ♪ ♪", "Nothing to see", "Don't look at me", "Only a T here"]);
    // Not a guest
    expect(pickLines(four("Soft featherbeds"), "Soft Featherbeds", seeded(1))![0]).toBe("♪ ♪ ♪");
    expect(pickLines("夜の海に灯り\n君の声が波に\n古いラジオを\n朝が来るのを", "夜の海", seeded(1))![0]).toBe("♪ ♪ ♪");
  });

  test("an album is one answer, whoever sings along", () => {
    const at = (n: number, path: string, more: Partial<LocalTrack>) => track(n, { path, album: "Scorpion", ...more });
    const songs = [
      at(1, "/m/Scorpion/1.mp3", { artist: "Drake" }),
      at(2, "/m/Scorpion/2.mp3", { artist: "Drake feat. JAY-Z" }),
      at(3, "/m/Scorpion/3.mp3", { artist: "Drake feat. Future" }),
      // The same album in another format
      at(4, "/flac/Scorpion/1.flac", { artist: "Drake" }),
      at(5, "/m/Other/1.mp3", { artist: "Scorpions" }),
    ];
    const all = allAnswers(songs, "cover");
    expect(all.map((a) => a.detail)).toEqual(["Drake", "Scorpions"]);
    for (const song of songs.slice(0, 4)) expect(songs.map((_, i) => i).filter((i) => all[i] && sameAnswer(all[i], answerFor(song, "cover")))).toEqual([0]);
    expect(suggest(all, "drake")).toHaveLength(1);
    expect(suggest(all, "/m/")).toEqual([]);
    // Guests don't make it another album among the choices
    expect(makeChoices(songs[0], "cover", songs, seeded(1)).filter((c) => c.detail.startsWith("Drake"))).toHaveLength(1);
  });

  test("points and suggestions", () => {
    expect(pointsFor(0, 0, false)).toBe(100);
    expect(pointsFor(3, 0, false)).toBe(25);
    expect(pointsFor(0, 99, true)).toBe(250);
    const all = allAnswers([track(1, { title: "Halo", artist: "Beyoncé" }), track(2, { title: "Say Halo", artist: "X" })], "sound");
    expect(suggest(all, "halo").map((a) => a.label)).toEqual(["Halo", "Say Halo"]);
    expect(suggest(all, "beyonce")).toHaveLength(1);
    expect(suggest(all, " ")).toEqual([]);
  });
});

describe("more quiz rounds", () => {
  const song = (n: number, more: Partial<LocalTrack> = {}): LocalTrack => ({ path: `/${n}.mp3`, title: `Song ${n}`, artist: `Artist ${n}`, album: `Album ${n}`, durationMs: 200_000, ...more });

  test("the next line has one right answer, and wrong ones from the same song", () => {
    const lyrics = ["We walk along the river", "The lights are going down", "I hear a distant engine", "You turn your collar up", "There's nothing left to borrow", "And no one in the town", "The morning finds us sleeping"].join("\n");
    for (let seed = 0; seed < 30; seed++) {
      const found = pickFinish(lyrics, seeded(seed))!;
      const all = lyrics.split("\n");
      expect(all[all.indexOf(found.lines[2]) + 1]).toBe(found.next);
      expect(new Set([found.next, ...found.wrong]).size).toBe(4);
      expect(found.wrong.some((w) => found.lines.includes(w))).toBe(false);
    }
  });

  test("a line that goes on in two ways isn't asked about", () => {
    const lyrics = ["One more night with you", "Falling down the stairs", "Hold me closer now", "Under northern skies", "Hold me closer now", "Over southern seas"].join("\n");
    for (let seed = 0; seed < 30; seed++) expect(pickFinish(lyrics, seeded(seed))?.lines[2]).not.toBe("Hold me closer now");
    expect(pickFinish("One two three\nFour five six", seeded(1))).toBeNull();
    expect(fillWrong("A b c", ["D e f"], ["a B, c", "G h i", "D e f", "J k l"], seeded(1)).sort()).toEqual(["D e f", "G h i", "J k l"]);
  });

  test("the oldest of four is right, and no two are from the same year", () => {
    const pool = Array.from({ length: 30 }, (_, i) => song(i, { year: 1990 + (i % 12) }));
    for (let seed = 0; seed < 20; seed++) {
      const { track, choices } = pickGroup("first", pool, () => 0, new Set(), seeded(seed))!;
      const years = choices.map((c) => Number(c.fact));
      expect(new Set(years).size).toBe(4);
      expect(track.year).toBe(Math.min(...years));
    }
    expect(pickGroup("first", [song(1), song(2), song(3), song(4)], () => 0, new Set(), seeded(1))).toBeNull();
  });

  test("plays have to be far enough apart to know", () => {
    const pool = Array.from({ length: 20 }, (_, i) => song(i));
    const plays = (t: LocalTrack) => 2 + Number(t.title.slice(5)) * 3;
    for (let seed = 0; seed < 20; seed++) {
      const group = pickGroup("plays", pool, plays, new Set(), seeded(seed));
      if (!group) continue;
      const counts = group.choices.map((c) => plays(c.track)).sort((a, b) => a - b);
      for (let i = 1; i < 4; i++) expect(counts[i]).toBeGreaterThanOrEqual(counts[i - 1] * 1.3);
      expect(plays(group.track)).toBe(counts[3]);
    }
  });
});

test("finishing a lyric works in languages without spaces", () => {
  const lyrics = ["夜に駆けてゆくように", "沈むように溶けてゆく", "二人だけの空が広がる", "さよならだけだった", "その一言で全てが分かった", "日が沈み出した空と君の姿"].join("\n");
  const found = pickFinish(lyrics, seeded(2))!;
  expect(lyrics.split("\n")[lyrics.split("\n").indexOf(found.lines[2]) + 1]).toBe(found.next);
  // One word is still too little
  expect(pickFinish(Array.from({ length: 8 }, (_, i) => `夜${i}`).join("\n"), seeded(2))).toBeNull();
});

test("the lyric games know every song whose words are kept for search", async () => {
  const tracks = Array.from({ length: 12 }, (_, i) => track(i));
  const lines = (n: number) => Array.from({ length: 8 }, (_, i) => `song ${n} sings line ${i}`);
  const sources = { tracks, plays: () => 1, songLyrics: {}, seenLyrics: new Map(), playing: null };
  const play = (knownWords: (t: LocalTrack) => string[] | null) => prepareRounds("finish", { ...sources, knownWords }, seeded(3), () => {}, () => false);
  expect(await play(() => null)).toHaveLength(0);
  expect(await play((t) => lines(tracks.indexOf(t)))).toHaveLength(10);
});
