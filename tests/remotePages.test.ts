import { expect, test } from "bun:test";
import { type PagesState, RemotePages } from "../src/lib/companion/pages";
import { PAGE_SIZE } from "../src/lib/companion/protocol";

const settle = () => new Promise((done) => setTimeout(done));

/** A list on the computer, which can shrink or stop answering. */
function list(length: number) {
  const computer = { all: Array.from({ length }, (_, i) => i), away: false, loading: false, asked: [] as number[] };
  let seen: PagesState<number> | undefined;
  const pages = new RemotePages<number>(async (offset, limit) => {
    computer.asked.push(offset);
    if (computer.away) throw new Error("Away");
    return { total: computer.all.length, items: computer.all.slice(offset, offset + limit), loading: computer.loading };
  }, (state) => (seen = state));
  return { computer, pages, state: () => seen! };
}

test("loads the next page only near the end, and each one once", async () => {
  const { computer, pages, state } = list(PAGE_SIZE * 2 + 5);
  pages.start();
  await settle();
  pages.near(3);
  expect(computer.asked).toEqual([0]);
  // A held key asks again and again
  for (let row = PAGE_SIZE - 10; row < PAGE_SIZE; row++) pages.near(row);
  await settle();
  expect(computer.asked).toEqual([0, PAGE_SIZE]);
  pages.near(PAGE_SIZE * 2 - 1);
  await settle();
  pages.near(PAGE_SIZE * 2 + 4);
  await settle();
  expect(computer.asked).toEqual([0, PAGE_SIZE, PAGE_SIZE * 2]);
  expect(state().items).toEqual(computer.all);
});

test("keeps what's there after an error, and goes on from it", async () => {
  const { computer, pages, state } = list(PAGE_SIZE + 5);
  computer.away = true;
  pages.start();
  await settle();
  expect(state()).toMatchObject({ ready: false, error: "Away" });
  computer.away = false;
  pages.start();
  await settle();
  computer.away = true;
  pages.near(PAGE_SIZE - 1);
  await settle();
  expect([state().items.length, state().error]).toEqual([PAGE_SIZE, "Away"]);
  computer.away = false;
  pages.start();
  await settle();
  expect([state().items.length, state().error]).toEqual([PAGE_SIZE + 5, ""]);
});

test("a list that got shorter ends, and a closed one says nothing any more", async () => {
  const { computer, pages, state } = list(PAGE_SIZE + 5);
  pages.start();
  await settle();
  computer.all.length = 20;
  pages.near(PAGE_SIZE - 1);
  await settle();
  expect(state()).toMatchObject({ total: PAGE_SIZE });
  const other = list(3);
  other.pages.start();
  other.pages.stop();
  await settle();
  expect(other.state()).toBeUndefined();
});
