import { mayChangeData } from "@/dev/sims/allowed";
import { CONNECTION_SIMS } from "@/dev/sims/connections";
import { DATA_SIMS } from "@/dev/sims/data";
import { DATE_SIMS } from "@/dev/sims/dates";
import { DEVICE_SIMS } from "@/dev/sims/devices";
import { JAM_SIMS } from "@/dev/sims/jam";
import { MILESTONE_SIMS } from "@/dev/sims/milestones";
import { PLAYER_SIMS } from "@/dev/sims/player";
import { QUIZ_SIMS } from "@/dev/sims/quiz";
import { SCREEN_SIMS } from "@/dev/sims/screens";
import { SOUND_SIMS } from "@/dev/sims/sound";
import { SURPRISE_SIMS } from "@/dev/sims/surprises";
import { Stopped } from "@/dev/sims/show";
import type { Sim, SimInfo } from "@/dev/sims/types";
import { recorder } from "@/lib/dev/record";

export const SIMS: readonly Sim[] = [...PLAYER_SIMS, ...DATE_SIMS, ...SURPRISE_SIMS, ...MILESTONE_SIMS, ...JAM_SIMS, ...QUIZ_SIMS, ...CONNECTION_SIMS, ...DEVICE_SIMS, ...SOUND_SIMS, ...SCREEN_SIMS, ...DATA_SIMS];

/** Without what they do, since that can't be sent to another window. */
export const simList = (): SimInfo[] => SIMS.filter((s) => s.here?.() ?? true).map(({ run: _, here: __, ...info }) => info);

export async function runSim({ id, value }: { id: string; value?: string }) {
  const sim = SIMS.find((s) => s.id === id);
  if (!sim) throw new Error("There's no such simulation.");
  if (sim.here && !sim.here()) throw new Error("This one doesn't work here.");
  if (sim.changesData && !mayChangeData()) throw new Error("This changes what's saved. Switch to test data in Data first.");
  const picked = value ?? sim.choices?.[0].id ?? sim.input?.value ?? "";
  recorder.add({ level: "info", area: "tools", text: `Simulate: ${sim.name}`, details: picked ? { with: picked } : undefined });
  try {
    await sim.run(picked);
  } catch (problem) {
    if (!(problem instanceof Stopped)) throw problem;
  }
}
