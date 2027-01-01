import { describe, expect, test } from "bun:test";
import { parseSyncedLrc } from "../src/lib/lyrics/lrclib";
import {
  parseSoloistItem,
  parseSoloistQueueEntry,
  upgradeSpotifyImageUrl,
} from "../src/lib/soloist/soloistClient";
import { formatDuration } from "../src/lib/utils";
import { parseSpotifyShareInput } from "../src/store/extrasStore";

describe("Spotify Soloist entity parser", () => {
  test("extracts title, creators, album, duration, and highest-res image", () => {
    const parsed = parseSoloistItem({
      uri: "spotify:track:5TTGoX70AFrTvuEtqHK37S",
      entity_type: "track",
      decorations: {
        identity: {
          name: "No. 1 Party Anthem",
          duration_ms: 243000,
        },
        creators: [
          {
            uri: "spotify:artist:7Ln80lUS6He07XvHI8qqHH",
            entity_type: "artist",
            decorations: { identity: { name: "Arctic Monkeys" } },
          },
        ],
        parent: {
          uri: "spotify:album:78bpIziExqiI9qztvNFlQu",
          entity_type: "album",
          decorations: {
            identity: { name: "AM" },
            images: [
              { size: "small", url: "https://i.scdn.co/image/ab67616d00004851abc", width: 64 },
              { size: "xlarge", url: "https://i.scdn.co/image/ab67616d0000b273xyz", width: 640 },
            ],
          },
        },
      },
    });

    expect(parsed).not.toBeNull();
    expect(parsed!.title).toBe("No. 1 Party Anthem");
    expect(parsed!.artist).toBe("Arctic Monkeys");
    expect(parsed!.album).toBe("AM");
    expect(parsed!.durationMs).toBe(243000);
    expect(parsed!.coverUrl).toBe("https://i.scdn.co/image/ab67616d0000b273xyz");
  });

  test("recursively finds artist entities nested under unknown keys", () => {
    const parsed = parseSoloistItem({
      uri: "spotify:track:0InIeZW4P6VO7dUGRM4AKH",
      entity_type: "track",
      decorations: {
        identity: { name: "Sienna" },
        nested_contributors: {
          primary: {
            uri: "spotify:artist:2sSGPbdZJkaSE2AbcGOACx",
            entity_type: "artist",
            decorations: { identity: { name: "The Marías" } },
          },
        },
      },
    });

    expect(parsed).not.toBeNull();
    expect(parsed!.artist).toBe("The Marías");
  });

  test("upgrades 64x64 and 300x300 Spotify CDN URLs to 640x640", () => {
    expect(
      upgradeSpotifyImageUrl("https://i.scdn.co/image/ab67616d00004851123456")
    ).toBe("https://i.scdn.co/image/ab67616d0000b273123456");

    expect(
      upgradeSpotifyImageUrl("https://i.scdn.co/image/ab67616d00001e02abcdef")
    ).toBe("https://i.scdn.co/image/ab67616d0000b273abcdef");
  });

  test("unwraps Soloist queue_changed upcoming entries with uid, source, and item", () => {
    const entry = parseSoloistQueueEntry({
      uid: "q-1",
      source: "queue",
      item: {
        uri: "spotify:track:2JRo0gjbX4GrCqBYdRohoo",
        entity_type: "track",
        decorations: {
          identity: { title: "Next Up Track" },
          creators: [
            {
              uri: "spotify:artist:123",
              entity_type: "artist",
              decorations: { identity: { name: "Cigarettes After Sex" } },
            },
          ],
        },
      },
    });

    expect(entry).not.toBeNull();
    expect(entry!.title).toBe("Next Up Track");
    expect(entry!.artist).toBe("Cigarettes After Sex");
    expect(entry!.queueSource).toBe("queue");
  });
});

describe("Synced LRC parser", () => {
  test("parses and sorts timestamps including centiseconds and milliseconds", () => {
    const lrc = [
      "[00:12.50] Second line",
      "[00:05.125] First line",
      "[00:20.00] ",
    ].join("\n");

    const lines = parseSyncedLrc(lrc);
    expect(lines).toEqual([
      { timeMs: 5125, text: "First line" },
      { timeMs: 12500, text: "Second line" },
      { timeMs: 20000, text: "♪" },
    ]);
  });
});

describe("Utilities", () => {
  test("formatDuration formats milliseconds as m:ss", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65_000)).toBe("1:05");
    expect(formatDuration(238_900)).toBe("3:58");
  });

  test("parseSpotifyShareInput parses playlist, album, artist, and track links/URIs", () => {
    expect(
      parseSpotifyShareInput("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc")
    ).toEqual({
      uri: "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M",
      kind: "playlist",
      spotifyUrl: "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
    });

    expect(
      parseSpotifyShareInput("spotify:album:78bpIziExqiI9qztvNFlQu")
    ).toEqual({
      uri: "spotify:album:78bpIziExqiI9qztvNFlQu",
      kind: "album",
      spotifyUrl: "https://open.spotify.com/album/78bpIziExqiI9qztvNFlQu",
    });

    expect(parseSpotifyShareInput("not a link")).toBeNull();
  });
});
