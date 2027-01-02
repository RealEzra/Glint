import { create } from "zustand";
import type { DemoSurface } from "@/components/demo/DemoSwitcher";

export type Part = "page" | "player" | "everything";

/** What the dev tools do to the screen: another device's layout in front of Glint, or an error in a part of it. */
export const useDevScreen = create<{ surface: DemoSurface | null; tvPage: "quiz" | "karaoke" | null; broken: Part | null }>(() => ({ surface: null, tvPage: null, broken: null }));

/** Draws nothing, and fails when it's asked to. */
export function Breakable({ part }: { part: Part }) {
  const broken = useDevScreen((s) => s.broken === part);
  if (broken) throw new Error(`An error in ${part === "everything" ? "all of Glint" : `the ${part}`}, made by the dev tools`);
  return null;
}
