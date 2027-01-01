import { expect, test } from "bun:test";
import { discordSong, sameStatus } from "../src/lib/discordStatus";

const track = { title: "Song", artist: "Someone", album: "Album", coverUrl: "https://i.scdn.co/1", durationMs: 200_000 };

test("shows the playing song with its times", () => {
  expect(discordSong({ track, isPlaying: true, progressMs: 50_000.4 }, 1_000_000)).toEqual({
    title: "Song", artist: "Someone", album: "Album", coverUrl: "https://i.scdn.co/1", startedAt: 950_000, endsAt: 1_150_000,
  });
  expect(discordSong({ track, isPlaying: true, progressMs: 50_000, speed: 2 }, 1_000_000)).toMatchObject({ startedAt: 975_000, endsAt: 1_075_000 });
  // The position is from a moment ago
  expect(discordSong({ track, isPlaying: true, progressMs: 50_000, progressUpdatedAt: 998_000 }, 1_000_000)).toMatchObject({ startedAt: 948_000 });
  expect(discordSong({ track, isPlaying: false, progressMs: 0 }, 0)).toBeNull();
  expect(discordSong({ track: null, isPlaying: true, progressMs: 0 }, 0)).toBeNull();
  const local = { ...track, coverUrl: "data:image/png;base64,A", artist: "Unknown Artist", durationMs: 0 };
  expect(discordSong({ track: local, isPlaying: true, progressMs: 9 }, 99)).toMatchObject({ coverUrl: null, artist: "", startedAt: null, endsAt: null });
});

test("updates after a seek or a new song, not as time passes", () => {
  const at = (progressMs: number, now: number, patch = {}) => discordSong({ track: { ...track, ...patch }, isPlaying: true, progressMs }, now);
  const shown = at(0, 1_000_000);
  expect(sameStatus(shown, at(60_000, 1_060_900))).toBe(true);
  expect(sameStatus(shown, at(90_000, 1_060_000))).toBe(false);
  expect(sameStatus(shown, at(0, 1_000_000, { title: "Next" }))).toBe(false);
  expect(sameStatus(shown, null)).toBe(false);
  expect(sameStatus(null, null)).toBe(true);
});

test("the button for a Jam comes and goes at once", () => {
  const playing = { track, isPlaying: true, progressMs: 0 };
  const jam = discordSong(playing, 1_000_000, "https://glintmedia.app/jam/ABCD-2345");
  expect(jam?.jamUrl).toBe("https://glintmedia.app/jam/ABCD-2345");
  expect(discordSong(playing, 1_000_000)).not.toHaveProperty("jamUrl");
  expect(sameStatus(jam, discordSong(playing, 1_000_000))).toBe(false);
  expect(discordSong({ ...playing, isPlaying: false }, 0, "https://glintmedia.app/jam/ABCD-2345")).toBeNull();
});
