/** The address other devices open Glint at. Rust puts the best one first, and people can choose another. */
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@/lib/native";

export interface LanAddress {
  /** The network adapter, like "Wi-Fi". */
  name: string;
  ip: string;
}

/** Only for this computer, so it isn't part of the settings and their backups. */
const CHOSEN = "glint_lan_adapter";
const LOOK_AGAIN_MS = 5000;

/** Kept by adapter, since a router can hand out another address. */
export const pickLanAddress = (all: LanAddress[], chosen: string | null): LanAddress | null =>
  all.find((a) => a.name === chosen) ?? all[0] ?? null;

const listAddresses = () => invoke<LanAddress[]>("get_lan_addresses").then((all) => all ?? [], () => []);

/** Null without a network. */
export async function getLanIp(): Promise<string | null> {
  return pickLanAddress(await listAddresses(), localStorage.getItem(CHOSEN))?.ip ?? null;
}

export function useLanAddress(enabled = true) {
  const [all, setAll] = useState<LanAddress[]>([]);
  const [chosen, setChosen] = useState(() => localStorage.getItem(CHOSEN));

  useEffect(() => {
    if (!enabled) return;
    const look = () => void listAddresses().then((next) => setAll((all) => (JSON.stringify(all) === JSON.stringify(next) ? all : next)));
    look();
    // The network can come later, or be another one after the computer slept
    const events = ["online", "offline", "focus"];
    for (const name of events) window.addEventListener(name, look);
    // The TV window shows the address too, and the choice is made in the main window
    const follow = (e: StorageEvent) => e.key === CHOSEN && setChosen(e.newValue);
    window.addEventListener("storage", follow);
    return () => {
      for (const name of events) window.removeEventListener(name, look);
      window.removeEventListener("storage", follow);
    };
  }, [enabled]);

  // Nothing tells for sure when there's a network, so without one it keeps looking
  const missing = enabled && all.length === 0;
  useEffect(() => {
    if (!missing) return;
    const timer = window.setInterval(() => void listAddresses().then((next) => next.length > 0 && setAll(next)), LOOK_AGAIN_MS);
    return () => window.clearInterval(timer);
  }, [missing]);

  const choose = useCallback((name: string) => {
    localStorage.setItem(CHOSEN, name);
    setChosen(name);
  }, []);
  const address = pickLanAddress(all, chosen);
  return { all, address, lanIp: address?.ip ?? null, choose };
}
