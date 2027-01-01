import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { fetchWithin } from "@/lib/companion/connection";
import { isAndroidRuntime, isDemoMode, isMainWindow, isTauriRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

/** Whether guests can add songs, and the page they do it on while they can. */
interface Jukebox {
  on: boolean;
  path: string | null;
}

const OFF: Jukebox = { on: false, path: null };
/** Every screen shows the same code, so it follows what another one changed. */
const CHECK_MS = 5000;

/** Asks the server, or turns the jukebox on or off first. */
async function ask(on?: boolean): Promise<Jukebox> {
  if (isTauriRuntime()) return on === undefined ? invoke<Jukebox>("get_jukebox") : invoke<Jukebox>("set_jukebox", { on });
  const change = on === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on }) };
  const res = await fetchWithin(CHECK_MS, "/api/jukebox", change);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as Jukebox;
}

/** The jukebox belongs to the computer. Its main window keeps the setting, and other screens ask the server. */
export function useJukebox(): Jukebox & { turn: (on: boolean) => void } {
  const saved = useAppStore((s) => Boolean(s.tv.jukeboxQr));
  const setTv = useAppStore((s) => s.setTv);
  // The demo has no server, so its code opens the demo itself
  const ownSetting = isDemoMode() || isMainWindow() || isAndroidRuntime();
  const [found, setFound] = useState(OFF);

  useEffect(() => {
    if (ownSetting) return;
    let stopped = false;
    const check = () => void ask().then((next) => {
      if (!stopped) setFound((old) => (old.on === next.on && old.path === next.path ? old : next));
    }, () => {});
    check();
    const id = window.setInterval(check, CHECK_MS);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, [ownSetting]);

  const turn = useCallback((on: boolean) => {
    if (ownSetting) setTv({ jukeboxQr: on });
    else void ask(on).then(setFound, () => {});
  }, [ownSetting, setTv]);

  return ownSetting ? { on: saved, path: saved ? "/" : null, turn } : { ...found, turn };
}

/** Lets guests in while the setting is on, and follows TVs that change it. */
export function useServeJukebox() {
  const on = useAppStore((s) => Boolean(s.tv.jukeboxQr));
  useEffect(() => {
    if (isMainWindow()) invoke("set_jukebox", { on }).catch(() => {});
  }, [on]);
  useEffect(() => {
    if (!isMainWindow()) return;
    const listening = listen<boolean>("glint-jukebox", ({ payload }) => useAppStore.getState().setTv({ jukeboxQr: payload }));
    return () => void listening.then((stop) => stop()).catch(() => {});
  }, []);
}
