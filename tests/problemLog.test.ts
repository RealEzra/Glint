import { expect, test } from "bun:test";
import { type Problem, ProblemLog, problemLog, watchForProblems } from "../src/lib/problemLog";

function start() {
  const sent: Problem[] = [];
  const log = new ProblemLog(async (problem) => void sent.push(problem));
  const heard: Record<string, (e: unknown) => void> = {};
  const printed: unknown[][] = [];
  const out = { warn: (...p: unknown[]) => void printed.push(p), error: (...p: unknown[]) => void printed.push(p) } as unknown as Console;
  watchForProblems(log, { addEventListener: (kind: string, on: (e: unknown) => void) => void (heard[kind] = on) } as unknown as Window, out);
  return { sent, log, heard, out, printed };
}

test("notes uncaught errors and warnings, and still prints them", () => {
  const { sent, heard, out, printed } = start();
  heard.error({ error: new TypeError("x is not a function"), message: "Uncaught TypeError" });
  heard.error({ message: "Script error." });
  heard.error({ message: "ResizeObserver loop completed with undelivered notifications." });
  heard.unhandledrejection({ reason: "Couldn't save" });
  out.warn("Update failed:", new Error("offline"));
  out.error(null, undefined, 5);
  expect(sent.map((p) => p.message)).toEqual(["TypeError: x is not a function", "Script error.", "Not handled: Couldn't save", "Update failed: Error: offline", "null undefined 5"]);
  expect(sent[0].stack).toContain("problemLog.test.ts");
  expect(printed).toHaveLength(2);
});

test("never sends what's inside an object, and says which songs to take out", () => {
  const { sent, log } = start();
  log.names = () => ["Blue Moon", "", "Artist"];
  log.note("Bad item:", { title: "Blue Moon" }, ["Blue Moon"]);
  expect(sent[0].message).toBe("Bad item: (data) (data)");
  expect(sent[0].names).toEqual(["Blue Moon", "Artist"]);
});

test("the same error in every frame is sent once at first", () => {
  const { sent, log } = start();
  const error = new Error("again");
  for (let i = 0; i < 1000; i++) log.note(error);
  for (let i = 0; i < 200; i++) log.note(`different ${i}`);
  expect(sent.filter((p) => p.message === "Error: again")).toHaveLength(1);
  expect(sent.length).toBeLessThanOrEqual(50);
});

test("a log that doesn't work causes no error", async () => {
  const log = new ProblemLog(() => Promise.reject(new Error("no disk")));
  log.names = () => { throw new Error("no player"); };
  log.note("a", { get name() { throw new Error("odd"); } }, Object.create(null));
  log.note("b");
  await Promise.resolve();
});

test("browsers and the web demo keep no log", () => {
  // Loading the file outside the app leaves the console alone
  expect(problemLog).toBeInstanceOf(ProblemLog);
  expect(console.warn.toString()).not.toContain("log.note");
});
