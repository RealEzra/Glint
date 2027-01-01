/** Guess the song on a TV, seen from the screens that ask for it. */
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import type { QuizView } from "../src/lib/quiz/party";
import { forgetModules } from "./freshModules";

let quiz: typeof import("../src/lib/companion/quiz");
const real = { fetch: globalThis.fetch, window: globalThis.window };
let sent: { screen: boolean; action: unknown }[] = [];
let answer: () => Response | Promise<Response>;
let stop: (() => void)[] = [];

beforeAll(async () => {
  forgetModules();
  Object.assign(globalThis, { window: { location: { search: "", href: "http://192.168.1.2:4190/" }, addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout } });
  quiz = await import("../src/lib/companion/quiz");
});
afterAll(() => {
  Object.assign(globalThis, real);
  forgetModules();
});
beforeEach(() => {
  sent = [];
  answer = () => json({ ok: true, on: false });
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return answer();
  }) as unknown as typeof fetch;
});
afterEach(() => {
  for (const end of stop) end();
  stop = [];
});

const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
const soon = () => new Promise((resolve) => setTimeout(resolve, 5));
const player = (name: string, score: number, color = 0) => ({ name, color, score, gained: 0, answered: false, picked: null, away: false });
const view = (change: Partial<QuizView> = {}): QuizView => ({
  on: true, id: "a", game: "cover", phase: "question", round: 1, rounds: 10, leftMs: 20_000, choices: [], right: null, players: [], you: 0, yourChoice: null, problem: "", ...change,
});
const state = () => quiz.useQuizStore.getState();

test("a phone never says that it's a TV", async () => {
  stop.push(quiz.followQuiz({}));
  await soon();
  await state().act({ type: "join", name: "Ada" });
  expect(sent).toEqual([{ screen: false, action: null }, { screen: false, action: { type: "join", name: "Ada" } }]);
  expect(state()).toMatchObject({ view: null, known: true });
  stop.push(quiz.followQuiz({ screen: true, playing: true }));
  await soon();
  expect(sent[2]).toEqual({ screen: true, action: null });
});

test("an answer from before what someone just did doesn't undo it", async () => {
  let late: (res: Response) => void = () => {};
  answer = () => new Promise((resolve) => (late = resolve));
  stop.push(quiz.followQuiz({ playing: true }));
  await soon();
  answer = () => json({ ok: true, ...view({ yourChoice: 2 }) });
  const looking = late;
  await state().act({ type: "answer", round: 1, choice: 2 });
  looking(json({ ok: true, ...view() }));
  await soon();
  expect(state().view?.yourChoice).toBe(2);
});

test("what went wrong is shown, and the game stays", async () => {
  answer = () => json({ ok: true, ...view({ phase: "lobby" }) });
  stop.push(quiz.followQuiz({}));
  await soon();
  answer = () => json({ ok: false, error: "Someone already has that name." }, 409);
  await state().act({ type: "join", name: "Ada" });
  expect(state()).toMatchObject({ error: "Someone already has that name.", busy: false, view: { phase: "lobby" } });
  answer = () => Promise.reject(new Error("network"));
  await state().act({ type: "join", name: "Ada" });
  expect(state().error).toContain("Can't reach Glint");
});

test("the seconds don't jump when an answer takes a little longer", async () => {
  answer = () => json({ ok: true, ...view({ leftMs: 20_000 }) });
  stop.push(quiz.followQuiz({}));
  await soon();
  const { endsAt } = state();
  answer = () => json({ ok: true, ...view({ leftMs: 19_700 }) });
  await state().act({ type: "next" });
  expect(state().endsAt).toBe(endsAt);
  answer = () => json({ ok: true, ...view({ round: 2, leftMs: 20_000 }) });
  await state().act({ type: "next" });
  expect(state().endsAt).toBeGreaterThanOrEqual(endsAt);
  answer = () => json({ ok: true, ...view({ round: 2, leftMs: 5000 }) });
  await state().act({ type: "next" });
  expect(state().endsAt).toBeLessThan(endsAt);
});

test("nothing old is left once nobody shows the game", async () => {
  answer = () => json({ ok: true, ...view() });
  const end = quiz.followQuiz({ screen: true });
  await soon();
  expect(state().view).not.toBeNull();
  const closing = state().act({ type: "close" });
  end();
  await closing;
  expect(state()).toMatchObject({ view: null, known: false });
});

test("people with the same points share a place", () => {
  const places = quiz.ranking(view({ players: [player("Ada", 50), player("Ben", 90), player("Cleo", 90), player("Dan", 10)] }));
  expect(places.map(({ player: p, place, index }) => [p.name, place, index])).toEqual([["Ben", 1, 1], ["Cleo", 1, 2], ["Ada", 3, 0], ["Dan", 4, 3]]);
});
