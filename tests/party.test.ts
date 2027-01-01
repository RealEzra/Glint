import { expect, test } from "bun:test";
import { countTap, LOGO_TAPS, SECRETS, SecretKeys } from "../src/lib/party/keys";
import { EQUALIZER_PRESETS } from "../src/lib/local/sound";
import { cssColor, fillFor, hexColor, hueAt, paintGradient, PARTY_COLORS, TURN_MS, turnAt } from "../src/lib/party/rainbow";
import { afterPetting, anyPets, awardFor, choiceOf, ComboWatch, type DiscoWatch, DustCloth, gathersDust, isSmile, newYearNow, NO_DISCO, passMilestone, petComesBy, type PetMood, petNext, petsCalled, petsOf, readReached, starFalls, watchForDisco, weatherFor, whoComesBy } from "../src/lib/party/surprises";
import { contrastRatio, hexLuminance } from "../src/lib/theme/contrast";

const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const every = Array.from({ length: 360 }, (_, h) => h);

test("the rainbow has no jumps, in place or in time", () => {
  for (let i = 0; i < 100; i++) {
    const at = i / 100;
    expect(apart(hueAt(at, 0.3, 0.4), hueAt(at + 0.01, 0.3, 0.4))).toBeLessThan(3);
    expect(apart(hueAt(0.2, at, 0.4), hueAt(0.2, at + 0.01, 0.4))).toBeLessThan(3);
    // Also from the end of a turn to the start of the next
    expect(apart(hueAt(0.7, 0.9, at), hueAt(0.7, 0.9, (at + 0.01) % 1))).toBeLessThan(6);
  }
  expect(turnAt(TURN_MS * 7 + TURN_MS / 2)).toBe(0.5);
});

test("party colors stay readable all around the color wheel", () => {
  const light = hexLuminance("#e3e7ee");
  for (const h of every) {
    const dark = hexLuminance(hexColor(PARTY_COLORS.dark.accent, h));
    const darkWash = hexLuminance(hexColor(PARTY_COLORS.dark.wash, h));
    // The brightest card a dark theme has
    expect(contrastRatio(dark, hexLuminance("#2c2c2c"))).toBeGreaterThan(4.5);
    expect(contrastRatio(dark, hexLuminance("#0a0a10"))).toBeGreaterThan(4.5);
    expect(contrastRatio(hexLuminance("#f7f7f7"), darkWash)).toBeGreaterThan(7);
    // The gray text of each theme
    for (const gray of ["#8f939b", "#b4b2a8", "#8f98ab", "#7e948c", "#8b8b94", "#a6a6a6"]) {
      expect(contrastRatio(hexLuminance(gray), darkWash)).toBeGreaterThan(4.5);
    }

    const accent = hexLuminance(hexColor(PARTY_COLORS.light.accent, h));
    const lightWash = hexLuminance(hexColor(PARTY_COLORS.light.wash, h));
    expect(contrastRatio(accent, 1)).toBeGreaterThan(4.5);
    expect(contrastRatio(accent, light)).toBeGreaterThan(4.5);
    expect(contrastRatio(accent, lightWash)).toBeGreaterThan(4.5);
    expect(contrastRatio(hexLuminance("#1a1a1a"), lightWash)).toBeGreaterThan(7);
    for (const gray of ["#5c5b57", "#444038", "#5d6678", "#52525b", "#5f5f5f"]) {
      expect(contrastRatio(hexLuminance(gray), lightWash)).toBeGreaterThan(4.5);
    }
    for (const [ink, back] of [[PARTY_COLORS.dark.ink, "#2c2c2c"], [PARTY_COLORS.light.ink, "#e3e7ee"]] as const) {
      expect(contrastRatio(hexLuminance(hexColor(ink, h)), hexLuminance(back))).toBeGreaterThan(4.5);
    }
  }
});

test("wide things and the background show the same gradient", () => {
  const area = { x: 0, y: 0.9, width: 1, height: 0 };
  const fill = fillFor(PARTY_COLORS.dark.accent, area, 0.25);
  expect(fill).toContain(cssColor(PARTY_COLORS.dark.accent, hueAt(0, 0.9, 0.25)));
  expect(fill).toContain(cssColor(PARTY_COLORS.dark.accent, hueAt(1, 0.9, 0.25)));

  const pixels = new Uint8ClampedArray(4 * 2 * 4);
  paintGradient(pixels, 4, 2, { x: 0, y: 0, width: 1, height: 1 }, 0.25, "dark");
  const hex = hexColor(PARTY_COLORS.dark.wash, Math.round(hueAt(0.125, 0.25, 0.25)));
  expect(`#${[...pixels.slice(0, 3)].map((v) => v.toString(16).padStart(2, "0")).join("")}`).toBe(hex);
  expect(pixels[7]).toBe(255);
});

const type = (keys: readonly string[], gap = 200, secrets = new SecretKeys()) => keys.map((k, i) => secrets.press(k, i * gap)).pop();

test("secret words work, typed at once", () => {
  expect(type(SECRETS.konami)).toBe("konami");
  expect(type(["ArrowUp", ...SECRETS.konami])).toBe("konami");
  expect(type([..."xxPaRtY"])).toBe("party");
  expect(type([..."ccat"])).toBe("cat");
  expect(type([..."Luna"])).toBe("luna");
  for (const word of ["quinn", "chunky", "bunny", "bunnies", "pet"] as const) expect(type([...word])).toBe(word);
  expect(type([..."parts"])).toBeNull();
  expect(type([..."cat"], 2500)).toBeNull();
  // A finished word doesn't count again
  const secrets = new SecretKeys();
  type([..."cat"], 100, secrets);
  expect(secrets.press("t", 500)).toBeNull();
});

test("the arrows of the long code don't move the song once it's clear what they are", () => {
  const during = (keys: readonly string[]) => {
    const secrets = new SecretKeys();
    return keys.map((k, i) => (secrets.press(k, i * 200), secrets.inCode));
  };
  expect(during(SECRETS.konami)).toEqual([false, false, false, false, true, true, true, true, true, true]);
  expect(during(["ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"])).not.toContain(true);
  // Another arrow in between starts over
  expect(during(["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowRight", "ArrowLeft"])).not.toContain(true);
});

test("seven quick taps on the logo", () => {
  let taps = { count: 0, at: 0 };
  for (let i = 1; i <= LOGO_TAPS; i++) taps = countTap(taps, 1000 + i * 300);
  expect(taps.count).toBe(7);
  expect(countTap(taps, taps.at + 100).count).toBe(1);
  expect(countTap({ count: 5, at: 1000 }, 2000).count).toBe(1);
});

test("snow in December and with songs about it, sparkles on New Year's Day", () => {
  const june = new Date(2026, 5, 3);
  expect(weatherFor(new Date(2026, 11, 1), "Anything")).toBe("snow");
  expect(weatherFor(new Date(2027, 0, 1), undefined)).toBe("sparkle");
  expect(weatherFor(new Date(2027, 0, 2), undefined)).toBeNull();
  expect(weatherFor(june, "Let It Snow!")).toBe("snow");
  expect(weatherFor(june, "Snowflakes")).toBe("snow");
  for (const title of ["Snowden", "Winter", "White Room"]) expect(weatherFor(june, title)).toBeNull();
  for (const title of ["Snowblind", "Snowstorm", "Snowbird", "Blizzard", "White Christmas (Remastered)", "Winter Wonderland"]) {
    expect(weatherFor(june, title)).toBe("snow");
  }
});

test("it rains with songs about rain, also in December, and not for words that only look like it", () => {
  const december = new Date(2026, 11, 5);
  for (const title of ["Purple Rain", "Rainy Days and Mondays", "Singin' in the Rain", "Raindrops Keep Fallin' on My Head", "Umbrella (feat. JAY-Z)", "Thunderstorm", "It's Raining Men"]) {
    expect(weatherFor(december, title)).toBe("rain");
  }
  for (const title of ["Rainbow", "Train in Vain", "Ukraine", "Brain Damage", "Restraint", "Rainer"]) expect(weatherFor(new Date(2026, 5, 3), title)).toBeNull();
  expect(weatherFor(december, "Snow and Rain")).toBe("snow");
});

test("a song played fifty times gets a gold record, and platinum after a hundred", () => {
  const song = { id: "a", title: "My Song", artist: "Someone" };
  const play = { trackId: "a", name: "My Song", artist: "Someone", durationMs: 1, playedAt: 1 };
  const times = (n: number) => Array.from({ length: n }, () => play);
  expect(awardFor(times(49), song)).toBeNull();
  expect(awardFor([...times(49), { ...play, trackId: "spotify:x", name: "my song " }], song)).toEqual({ metal: "gold", plays: 50 });
  expect(awardFor(times(99), song)?.metal).toBe("gold");
  expect(awardFor(times(100), song)).toEqual({ metal: "platinum", plays: 100 });
  expect(awardFor([...times(49), { ...play, trackId: "b", name: "Other" }], song)).toBeNull();
});

test("a shooting star only falls late at night, and a pet rarely comes", () => {
  expect(starFalls(new Date(2026, 5, 3, 2), 0)).toBe(true);
  expect(starFalls(new Date(2026, 5, 3, 14), 0)).toBe(false);
  expect(starFalls(new Date(2026, 5, 3, 2), 0.5)).toBe(false);
  expect(petComesBy(0.001)).toBe(true);
  expect(petComesBy(0.01)).toBe(false);
});

/** Looks every two seconds, and counts how often the disco ball came down. */
function listen(from: DiscoWatch, song: string, bpm: number | null, start: number, seconds: number, dice = 0) {
  let watch = from;
  let times = 0;
  for (let s = 0; s <= seconds; s += 2) {
    const seen = watchForDisco(watch, { song, bpm, at: start + s * 1000 }, () => dice);
    watch = seen.watch;
    if (seen.lower) times++;
  }
  return { watch, times };
}

test("the disco ball needs a steady tempo, and comes once per song and rarely", () => {
  expect(listen(NO_DISCO, "a", 120, 0, 10).times).toBe(0);
  expect(listen(NO_DISCO, "a", 128, 0, 100).times).toBe(0);
  expect(listen(NO_DISCO, "a", null, 0, 100).times).toBe(0);
  expect(listen(NO_DISCO, "a", 120, 0, 100, 0.9).times).toBe(0);
  const first = listen(NO_DISCO, "a", 121.6, 0, 200);
  expect(first.times).toBe(1);
  expect(listen(first.watch, "b", 120, 300_000, 200).times).toBe(0);
  expect(listen(first.watch, "b", 120, 3_600_000, 200).times).toBe(1);

  // A song that was paused doesn't get another throw, but has to be steady again if it had none
  const missed = listen(NO_DISCO, "a", 120, 0, 100, 0.9).watch;
  const paused = watchForDisco(missed, { song: null, bpm: null, at: 110_000 }, () => 0);
  expect(paused.lower).toBe(false);
  expect(listen(paused.watch, "a", 120, 120_000, 200).times).toBe(0);
  const early = watchForDisco(listen(NO_DISCO, "a", 120, 0, 10).watch, { song: null, bpm: null, at: 12_000 }, () => 0).watch;
  expect(listen(early, "a", 120, 14_000, 10).times).toBe(0);
  expect(listen(early, "a", 120, 14_000, 30).times).toBe(1);
});

test("milestones are celebrated once, and never for an older history", () => {
  expect(passMilestone(0, 99, 100)).toEqual({ reached: 100, celebrate: 100 });
  expect(passMilestone(100, 99, 100)).toEqual({ reached: 100, celebrate: null });
  expect(passMilestone(100, 999, 1000)).toEqual({ reached: 1000, celebrate: 1000 });
  expect(passMilestone(10_000, 24_999, 25_000)).toEqual({ reached: 25_000, celebrate: 25_000 });
  // Loading or restoring a history
  expect(passMilestone(0, 0, 1200)).toEqual({ reached: 1000, celebrate: null });
  expect(passMilestone(1000, 1200, 1201)).toEqual({ reached: 1000, celebrate: null });
  // Cleared, and started over
  expect(passMilestone(1000, 99, 100)).toEqual({ reached: 1000, celebrate: null });
  expect([null, "abc", "7", "-1", "NaN"].map(readReached)).toEqual([0, 0, 0, 0, 0]);
  expect(readReached("5000")).toBe(5000);
});

test("the equalizer smiles at a smile, and at no preset", () => {
  expect(isSmile([10, 8, 4, 0, -4, -6, -4, 1, 6, 10])).toBe(true);
  // By hand, a little uneven
  expect(isSmile([8, 7, 3, -2, -5, -4.5, -5, 0, 5, 6])).toBe(true);
  for (const { id, gains } of EQUALIZER_PRESETS) expect([id, isSmile(gains)]).toEqual([id, false]);
  // Sad, on one side only, and with a bump
  expect(isSmile([-10, -6, 0, 4, 6, 6, 4, 0, -6, -10])).toBe(false);
  expect(isSmile([10, 6, 0, -4, -6, -6, -6, -5, -4, 0])).toBe(false);
  expect(isSmile([10, 6, 0, 8, -6, -6, 0, 4, 6, 10])).toBe(false);
});

test("dust lies only on songs that weren't played for a year", () => {
  const now = new Date(2026, 5, 1).getTime();
  const daysAgo = (days: number) => now - days * 864e5;
  const play = (name: string, artist: string, days: number, trackId = `${name}${days}`) => ({ trackId, name, artist, durationMs: 200_000, playedAt: daysAgo(days) });
  const history = [play("Old Song", "Nova", 900), play("Both", "Nova", 800), play("By Id", "Nova", 700, "x"), play("Edge", "Nova", 364), play("Both", "Nova feat. Someone", 3)];
  const dusty = (title: string, artist: string, id = "new") => gathersDust(history, { id, title, artist }, now);
  expect(dusty("Old Song", "Nova")).toBe(true);
  expect(dusty("old song", "NOVA, Someone")).toBe(true);
  expect(dusty("Renamed", "Nova", "x")).toBe(true);
  // Played last week, played almost a year ago, never played, and another artist's song with the same name
  expect(dusty("Both", "Nova")).toBe(false);
  expect(dusty("Edge", "Nova")).toBe(false);
  expect(dusty("First Time", "Nova")).toBe(false);
  expect(dusty("Old Song", "Someone Else")).toBe(false);
  expect(gathersDust([], { id: "a", title: "A", artist: "B" }, now)).toBe(false);
});

test("wiping most of a cover cleans it, also a round one", () => {
  const wipeWhere = (inside: (x: number, y: number) => boolean) => {
    const cloth = new DustCloth();
    for (let y = 0.05; y < 1; y += 0.1) for (let x = 0.05; x < 1; x += 0.1) if (inside(x, y) && cloth.wipe(x, y, 0.085)) return true;
    return false;
  };
  expect(wipeWhere(() => true)).toBe(true);
  expect(wipeWhere((x, y) => Math.hypot(x - 0.5, y - 0.5) < 0.5)).toBe(true);
  expect(wipeWhere((x) => x < 0.5)).toBe(false);
  // The same place again and again isn't enough
  const cloth = new DustCloth();
  expect(Array.from({ length: 500 }, () => cloth.wipe(0.5, 0.5, 0.085)).some(Boolean)).toBe(false);
});

test("a pet naps while the music is paused, and leaves only after it woke up", () => {
  const live = (mood: PetMood, playing: boolean, forMs: number) => {
    for (let left = forMs; ; ) {
      const next = petNext(mood, playing);
      if (!next || next.afterMs > left) return mood;
      if (next.mood === "gone") return next.mood;
      left -= next.afterMs;
      mood = next.mood;
    }
  };
  expect(live("sitting", true, 60_000)).toBe("sitting");
  expect(live("sitting", true, 95_000)).toBe("gone");
  expect(live("sitting", false, 1000)).toBe("sitting");
  expect(live("sitting", false, 864e5)).toBe("napping");
  expect(live("napping", true, 1000)).toBe("waking");
  expect(live("napping", true, 60_000)).toBe("sitting");
  // Petted in its sleep it purrs and sleeps on, petted again it goes
  expect(afterPetting("napping")).toBe("dreaming");
  expect(live("dreaming", false, 864e5)).toBe("napping");
  expect(live(afterPetting("dreaming"), false, 1000)).toBe("gone");
  expect(live(afterPetting("sitting"), true, 5000)).toBe("gone");
});

test("a name calls its pet, and the bunnies always come together", () => {
  expect(["cat", "luna"].map(petsCalled)).toEqual(["luna", "luna"]);
  expect(["quinn", "chunky", "bunny", "bunnies"].map(petsCalled)).toEqual(["bunnies", "bunnies", "bunnies", "bunnies"]);
  expect(petsCalled("pet")).toBe("any");
  expect(["party", "konami", "constructor", ""].map(petsCalled)).toEqual([null, null, null, null]);
  expect(petsOf("everyone")).toEqual(["luna", "bunnies"]);
  expect([[], ["luna"], ["bunnies"], ["bunnies", "luna"]].map((here) => choiceOf(here as never))).toEqual([null, "luna", "bunnies", "everyone"]);
});

test("calling just any pet brings someone who isn't there yet", () => {
  const rolls = [0, 0.3, 0.5, 0.7, 0.999, 1];
  expect(new Set(rolls.map((roll) => anyPets([], roll)))).toEqual(new Set(["luna", "bunnies", "everyone"]));
  expect(new Set(rolls.map((roll) => anyPets(["luna"], roll)))).toEqual(new Set(["bunnies", "everyone"]));
  expect(new Set(rolls.map((roll) => anyPets(petsOf("everyone"), roll)))).toEqual(new Set(["luna", "bunnies"]));
  // By themselves, never all at once
  expect(new Set(rolls.map(whoComesBy))).toEqual(new Set(["luna", "bunnies"]));
});

test("people who send the same reaction together make a combo, but not too often", () => {
  const watch = new ComboWatch();
  expect(watch.add(1, "🔥", 0)).toBeNull();
  // Nobody makes one alone, and other reactions don't count
  expect(watch.add(1, "🔥", 500)).toBeNull();
  expect(watch.add(2, "🎉", 900)).toBeNull();
  const first = watch.add(2, "🔥", 1000);
  expect(first).toMatchObject({ reaction: "🔥", people: 2 });
  // Someone who joins in is added to it
  expect(watch.add(3, "🔥", 3000)).toEqual({ ...first!, people: 3 });
  expect(watch.add(3, "🔥", 3100)).toBeNull();
  // Too soon for another one, also for people who join it late
  expect([watch.add(1, "🔥", 7000), watch.add(2, "🔥", 7500), watch.add(3, "🔥", 8000)]).toEqual([null, null, null]);
  expect(watch.add(1, "🔥", 20_000)).toBeNull();
  // Too far apart
  expect(watch.add(2, "🔥", 22_600)).toBeNull();
  expect(watch.add(1, "🔥", 23_000)).toMatchObject({ people: 2 });
});

test("counts down the last ten seconds of the year, and shows the new one for a moment", () => {
  const at = (...time: [number, number, number, number, number, number, number]) => newYearNow(new Date(...time));
  expect(at(2026, 11, 31, 23, 59, 49, 0)).toEqual({ show: null, isYear: false, lookAgainMs: 1000 });
  expect(at(2026, 11, 31, 23, 59, 50, 0)).toEqual({ show: 10, isYear: false, lookAgainMs: 1000 });
  expect(at(2026, 11, 31, 23, 59, 58, 300)).toEqual({ show: 2, isYear: false, lookAgainMs: 700 });
  expect(at(2026, 11, 31, 23, 59, 59, 999)).toEqual({ show: 1, isYear: false, lookAgainMs: 1 });
  expect(at(2027, 0, 1, 0, 0, 0, 0)).toMatchObject({ show: 2027, isYear: true });
  expect(at(2027, 0, 1, 0, 0, 30, 0).show).toBeNull();
  // In summer it only looks now and then
  expect(at(2026, 5, 1, 12, 0, 0, 0)).toEqual({ show: null, isYear: false, lookAgainMs: 3_600_000 });

  // Following its own timers, every number is shown once, in order
  const seen: (number | null)[] = [];
  for (let now = new Date(2026, 11, 31, 22, 10, 0, 123).getTime(), i = 0; i < 40 && seen[seen.length - 2] !== 2027; i++) {
    const { show, lookAgainMs } = newYearNow(new Date(now));
    if (show !== seen[seen.length - 1]) seen.push(show);
    now += lookAgainMs;
  }
  expect(seen).toEqual([null, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 2027, null]);
});
