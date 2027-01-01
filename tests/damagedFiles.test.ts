import { expect, test } from "bun:test";
import { damagedText } from "../src/lib/damagedFiles";

test("names what was lost and where the damaged copy is", () => {
  expect(damagedText([])).toBeNull();
  const one = damagedText([{ name: "playlists.json", copy: "playlists.json.damaged" }])!;
  expect(one).toStartWith("Your playlists and favorites couldn't be read");
  expect(one).toContain("playlists.json.damaged");
  expect(damagedText([{ name: "new.json", copy: "new.json.damaged" }])).toStartWith("A saved file");
  expect(damagedText([{ name: "a.json", copy: "a.json.damaged" }, { name: "b.json", copy: "b.json.damaged-2" }])).toContain("a.json.damaged, b.json.damaged-2");
});
