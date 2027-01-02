import { afterAll, beforeEach, expect, test } from "bun:test";
import { fakeApp } from "./fakeApp";

const putBack = fakeApp(async () => null);
const { usePlayerStore } = await import("../src/store/playerStore");
const { QuietMusic } = await import("../src/lib/foryou/quietMusic");
afterAll(putBack);

const song = (id: string) => ({ id, title: id, artist: "Someone", album: "", durationMs: 200_000 }) as never;
const playing = () => usePlayerStore.getState().isPlaying;
beforeEach(() => usePlayerStore.setState({ track: song("a"), isPlaying: true, togglePlay: async () => usePlayerStore.setState((s) => ({ isPlaying: !s.isPlaying })) }));

test("the music goes on after a game that paused it", () => {
  const quiet = new QuietMusic();
  quiet.pause();
  quiet.pause();
  expect(playing()).toBe(false);
  quiet.goOn();
  expect(playing()).toBe(true);
});

test("music that was paused before stays paused", () => {
  usePlayerStore.setState({ isPlaying: false });
  const quiet = new QuietMusic();
  quiet.pause();
  quiet.goOn();
  expect(playing()).toBe(false);
});

test("whoever plays, pauses or changes something meanwhile has decided for themselves", () => {
  const quiet = new QuietMusic();
  quiet.pause();
  void usePlayerStore.getState().togglePlay();
  void usePlayerStore.getState().togglePlay();
  quiet.goOn();
  expect(playing()).toBe(false);

  usePlayerStore.setState({ isPlaying: true });
  quiet.pause();
  usePlayerStore.setState({ track: song("b") });
  quiet.goOn();
  expect(playing()).toBe(false);

  usePlayerStore.setState({ isPlaying: true });
  quiet.pause();
  quiet.forget();
  quiet.goOn();
  expect(playing()).toBe(false);
});
