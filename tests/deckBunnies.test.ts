import { expect, test } from "bun:test";
import { bunnyMoods } from "@/lib/party/deckBunnies";

const on = { playing: true };
const off = { playing: false };

test("whoever sits on the record that's heard is awake", () => {
  expect(bunnyMoods({ left: on, right: on, fader: 0.1, synced: true })).toEqual({ left: "perky", right: "dozes" });
  expect(bunnyMoods({ left: on, right: on, fader: 0.9, synced: false })).toEqual({ left: "dozes", right: "perky" });
  expect(bunnyMoods({ left: off, right: off, fader: 0, synced: false })).toEqual({ left: "sits", right: "dozes" });
});

test("they're only happy together in the middle, on one beat", () => {
  expect(bunnyMoods({ left: on, right: on, fader: 0.52, synced: true })).toEqual({ left: "together", right: "together" });
  expect(bunnyMoods({ left: on, right: on, fader: 0.5, synced: false })).toEqual({ left: "sits", right: "sits" });
  expect(bunnyMoods({ left: on, right: off, fader: 0.5, synced: true })).toEqual({ left: "sits", right: "sits" });
});
