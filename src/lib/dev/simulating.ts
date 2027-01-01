/**
 * What the dev tools are making up right now, and what may leave Glint meanwhile. A made-up song must never end up in
 * the history, on ListenBrainz or Discord, or on the lamps in someone's room. Empty while the dev tools are off.
 */
import { keep } from "@/lib/keep";
import { usesTestData } from "@/lib/dev/devState";
import { clearRules } from "@/lib/dev/rules";

export interface Simulation {
  id: string;
  name: string;
  /** Something plays, rings or happens that isn't real, so nothing outside may hear of it. */
  music?: boolean;
  stop: () => void;
}

let active: readonly Simulation[] = [];
const heard = new Set<() => void>();
const changed = (next: readonly Simulation[]) => {
  active = next;
  heard.forEach((run) => run());
};

export const simulations = () => active;
export function subscribeSimulations(run: () => void): () => void {
  heard.add(run);
  return () => heard.delete(run);
}

/** Call it before anything made up happens. One with the same id ends first. */
export function beginSimulation(simulation: Simulation) {
  endSimulation(simulation.id);
  changed([...active, simulation]);
}

export function endSimulation(id: string) {
  const found = active.find((s) => s.id === id);
  if (!found) return;
  try {
    // While it still counts, so what it puts back can't be mistaken for something real
    found.stop();
  } finally {
    changed(active.filter((s) => s !== found));
  }
}

export function endAllSimulations() {
  for (const { id } of [...active].reverse()) {
    try {
      endSimulation(id);
    } catch (problem) {
      console.error("Couldn't end a simulation:", problem);
    }
  }
  clearRules();
}

/** Whether what plays is made up. */
export const fakesMusic = () => active.some((s) => s.music);

/* ---- What may leave Glint ---- */

export const OUTSIDE = [
  { id: "scrobbles", name: "ListenBrainz and your music server", about: "Send what plays there." },
  { id: "discord", name: "Discord", about: "Show the song on your profile." },
  { id: "lights", name: "Lights", about: "Change the lamps in your room." },
  { id: "backups", name: "Weekly backups", about: "Make them from the test data." },
] as const;
export type Outside = (typeof OUTSIDE)[number]["id"];

/** Only ever read with test data on, so it's kept with the test data. */
const KEY = "glint_dev_outside";

function readAllowed(): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.filter((s) => typeof s === "string") : []);
  } catch {
    return new Set();
  }
}

let allowed: Set<string> | null = null;
export const isAllowed = (what: Outside) => (allowed ??= readAllowed()).has(what);

export function allowOutside(what: Outside, on: boolean) {
  isAllowed(what);
  if (on) allowed!.add(what);
  else allowed!.delete(what);
  keep(KEY, JSON.stringify([...allowed!]));
  heard.forEach((run) => run());
}

/** Whether something may leave Glint now. Always, without the dev tools. */
export const mayReach = (what: Outside): boolean => (what === "backups" || !fakesMusic()) && (!usesTestData() || isAllowed(what));
