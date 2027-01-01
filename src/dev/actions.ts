/** Everything the panel can ask of Glint. All of it happens in the main window, wherever the panel is. */
import { send } from "@/dev/channel";
import { readInfo } from "@/dev/info";
import { readPerformance } from "@/dev/performance";
import { type BeginFrom, chooseData, turnOff } from "@/dev/restart";
import { runSim, simList } from "@/dev/sims/all";
import { mayChangeData } from "@/dev/sims/allowed";
import { saveSnapshot } from "@/dev/snapshot";
import { readState } from "@/dev/state";
import { recorder } from "@/lib/dev/record";
import { allowOutside, endAllSimulations, endSimulation, isAllowed, OUTSIDE, type Outside } from "@/lib/dev/simulating";
import { devState } from "@/lib/dev/devState";
import { invoke } from "@/lib/ipc";
import { isDemoMode, isMainWindow } from "@/lib/runtime";
import { saveFile } from "@/lib/saveFile";

/** Each knows what it gets. The panel is the only one that asks. */
const ACTIONS: Record<string, (args: never) => unknown> = {
  hello: () => null,
  clearLogs: () => {
    recorder.clear();
    send({ kind: "cleared" });
  },
  save: ({ name, contents }: { name: string; contents: string }) => saveFile(name, contents),
  info: readInfo,
  state: readState,
  performance: readPerformance,
  snapshot: saveSnapshot,
  simulations: () => ({ list: simList(), mayChange: mayChangeData() }),
  simulate: runSim,
  data: () => ({
    ...devState(),
    canSwitch: !isDemoMode(),
    canOpenWindow: isMainWindow() || isDemoMode(),
    outside: OUTSIDE.map(({ id }) => ({ id, on: isAllowed(id) })),
  }),
  chooseData: ({ test, from }: { test: boolean; from?: BeginFrom }) => chooseData(test, from),
  allowOutside: ({ id, on }: { id: Outside; on: boolean }) => allowOutside(id, on),
  turnOff,
  end: ({ id }: { id: string }) => endSimulation(id),
  endAll: endAllSimulations,
  openWindow: async () => {
    if (isMainWindow()) return invoke("open_dev_window");
    const url = new URL(window.location.href);
    url.searchParams.set("mode", "devtools");
    url.hash = "";
    if (!window.open(url, "glint-dev", "width=720,height=760")) throw new Error("The browser didn't let the window open.");
  },
};

export async function act(what: string, args: unknown = {}): Promise<unknown> {
  const action = ACTIONS[what];
  if (!action) throw new Error(`The dev tools can't do "${what}".`);
  return action(args as never);
}
