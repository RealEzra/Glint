/** Starting Glint again, which is the only way to other data: everything it has open belongs to one set. */
import { exit, relaunch } from "@tauri-apps/plugin-process";
import { devState } from "@/lib/dev/devState";
import { invoke } from "@/lib/ipc";
import { getAndroidBridge, isTauriRuntime } from "@/lib/runtime";

export type BeginFrom = "copy" | "empty" | "library";

export async function chooseData(test: boolean, reset?: BeginFrom) {
  if (isTauriRuntime()) {
    await invoke("choose_dev_data", { test, reset: reset ?? null });
    return restart();
  }
  // A browser has no app to ask. index.html reads this.
  const before = JSON.parse(localStorage.getItem("glint_dev") ?? "{}") as { reset?: unknown };
  const began = before.reset !== undefined;
  const from = reset ?? (test && !began ? "copy" : undefined);
  localStorage.setItem("glint_dev", JSON.stringify({ enabled: true, testData: test, reset: from ? { from, id: Date.now() } : before.reset }));
  window.location.reload();
}

/** Until someone turns them on again. Glint goes back to the real data. */
export async function turnOff() {
  if (isTauriRuntime()) {
    await invoke("set_dev_tools", { enabled: false });
    return restart();
  }
  localStorage.removeItem("glint_dev");
  window.location.reload();
}

export async function restart() {
  const bridge = getAndroidBridge();
  if (bridge) {
    if (!bridge.restartApp) throw new Error("Close Glint and open it again.");
    return bridge.restartApp();
  }
  // `tauri dev` stops when its app does, so a new one would have no page to show
  if (devState().development) await exit(0);
  else await relaunch();
}
