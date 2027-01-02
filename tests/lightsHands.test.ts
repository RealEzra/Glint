/** The lights follow a build-up and a hand on the record. */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { fakeApp } from "./fakeApp";

let sent: [string, Record<string, unknown>][] = [];
let putBack: () => void;
let followHands: typeof import("../src/lib/lights/hands").followHands;
beforeAll(async () => {
  putBack = fakeApp((async (command: string, args: Record<string, unknown>) => void sent.push([command, args])) as never);
  ({ followHands } = await import("../src/lib/lights/hands"));
});
afterAll(() => putBack());
beforeEach(() => void (sent = []));

const say = (name: string, detail: object) => window.dispatchEvent(new CustomEvent(name, { detail }));

test("the build-up goes to the lights as it happens", () => {
  const stop = followHands();
  say("glint-build", { phase: "up", ms: 3999.6 });
  say("glint-build", { phase: "drop", ms: 500 });
  stop();
  say("glint-build", { phase: "up", ms: 4000 });
  expect(sent).toEqual([["set_lights_build", { phase: "up", ms: 4000 }], ["set_lights_build", { phase: "drop", ms: 500 }]]);
});

test("a hand on the record is told a few times a second, and letting go right away", async () => {
  const stop = followHands();
  // Nobody held it
  say("glint:scratch", { speed: null });
  for (let i = 0; i < 20; i++) {
    say("glint:scratch", { speed: i / 10 });
    await Bun.sleep(8);
  }
  expect(sent.length).toBeGreaterThan(1);
  expect(sent.length).toBeLessThan(8);
  say("glint:scratch", { speed: null });
  expect(sent.at(-1)).toEqual(["set_lights_hand", { speed: null }]);
  const count = sent.length;
  await Bun.sleep(70);
  expect(sent).toHaveLength(count);
  // Switching the lights' settings while it's held
  say("glint:scratch", { speed: 0 });
  await Bun.sleep(70);
  stop();
  expect(sent.slice(-2)).toEqual([["set_lights_hand", { speed: 0 }], ["set_lights_hand", { speed: null }]]);
});
