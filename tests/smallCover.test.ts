import { expect, test } from "bun:test";
import { fullCover, smallCover } from "../src/lib/smallCover";

const cover = (letter: string, length: number) => `data:image/png;base64,${letter.repeat(length)}`;
const wait = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a large cover is made smaller once, and the original stays only for the playing song", async () => {
  const [first, second] = [cover("a", 900_000), cover("b", 900_000)];
  const arrived: string[] = [];
  let made = 0;
  const shrink = async (url: string) => (made++, `data:small-${url[22]}`);
  const look = (url: string | null) => smallCover(url, (small) => arrived.push(small), shrink);

  expect(look(first)).toBeNull();
  expect(look(first)).toBeNull();
  await wait();
  expect(look(first)).toBe("data:small-a");
  expect([made, arrived]).toEqual([1, ["data:small-a"]]);
  expect(fullCover("data:small-a")).toBe(first);

  // Skipped before its small cover was ready
  look(second);
  look(first);
  await wait();
  expect(arrived).toEqual(["data:small-a", "data:small-a"]);

  look(second);
  await wait();
  expect(fullCover("data:small-a")).toBeNull();
});

test("small covers and web addresses stay as they are, and so do covers that can't be made smaller", async () => {
  const never = () => {
    throw new Error("not needed");
  };
  for (const url of [null, cover("a", 50_000), "https://example.com/cover.jpg"]) expect(smallCover(url, never, never)).toBe(url);

  const broken = cover("c", 900_000);
  const arrived: string[] = [];
  smallCover(broken, (small) => arrived.push(small), async () => null);
  await wait();
  expect(arrived[0] === broken).toBe(true);
});
