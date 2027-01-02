import { expect, test } from "bun:test";
import { DEFAULT_GATE, type Gate, GATES, gateMoves, inBar, readGate, stepAt } from "../src/lib/local/gate";

const gate = (steps: string, more: Partial<Gate> = {}): Gate => ({ ...DEFAULT_GATE, steps: [...steps].map((s) => s === "x"), ...more });

test("every rhythm has sixteen steps", () => {
  for (const { steps } of GATES) expect(steps).toHaveLength(16);
});

test("steps are counted from the beat, also before it", () => {
  // A beat is half a second, and one of them is at 0.1
  expect([0.1, 0.22, 0.226, 0.6, 2.1, 0, -0.03].map((at) => stepAt(at, 0.1, 0.5))).toEqual([0, 0, 1, 4, 16, -1, -2]);
  expect([0, 15, 16, -1].map((step) => inBar(step, 0))).toEqual([0, 15, 0, 15]);
  // The bar begins a beat later
  expect([0, 4].map((step) => inBar(step, 1))).toEqual([12, 0]);
});

test("the song opens and closes on its steps", () => {
  const moves = gateMoves(gate("x.x.x.x.x.x.x.x.", { depth: 0.8 }), 0, 0.5, 0.01, 0.51);
  expect(moves.map((m) => [m.at, Math.round(m.level * 10) / 10])).toEqual([[0.125, 0.2], [0.25, 1], [0.375, 0.2], [0.5, 1]]);
});

test("pumping dips on each beat and comes back slowly", () => {
  const moves = gateMoves(gate("................", { mode: "pump" }), 0, 0.5, 0, 0.9);
  expect(moves.map((m) => m.level)).toEqual([0, 1, 0, 1]);
  expect(moves[1].ease).toBeGreaterThan(moves[0].ease * 10);
});

test("a dip that has begun still comes back, whenever someone looks", () => {
  const pump = gate("................", { mode: "pump" });
  for (let at = 0.001; at < 0.5; at += 0.01) {
    const moves = gateMoves(pump, 0, 0.5, at, at + 0.25);
    // It comes back 75 ms after the beat
    if (at < 0.075) expect(moves[0]).toMatchObject({ level: 1 });
    for (const move of moves) expect(move.at).toBeGreaterThanOrEqual(at);
  }
});

test("a saved rhythm is read again, and nonsense isn't", () => {
  expect(readGate(JSON.parse(JSON.stringify(DEFAULT_GATE)))).toEqual(DEFAULT_GATE);
  expect([readGate(null), readGate({}), readGate({ steps: [true] })]).toEqual([null, null, null]);
  expect(readGate({ ...DEFAULT_GATE, depth: 7, from: 9, mode: "x" })).toEqual(DEFAULT_GATE);
});
