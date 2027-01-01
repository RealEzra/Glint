import { expect, test } from "bun:test";
import { largeSpotifyCover } from "@/lib/spotifyCover";

test("small Spotify covers become the 640 px one", () => {
  const large = "https://i.scdn.co/image/ab67616d0000b273abc123";
  expect(largeSpotifyCover("https://i.scdn.co/image/ab67616d00004851abc123")).toBe(large);
  expect(largeSpotifyCover("https://i.scdn.co/image/ab67616d00001e02abc123")).toBe(large);
  expect(largeSpotifyCover(large)).toBe(large);
});

test("other covers stay as they are", () => {
  for (const url of ["data:image/jpeg;base64,/image/abc", "https://example.com/cover.jpg"]) expect(largeSpotifyCover(url)).toBe(url);
});
