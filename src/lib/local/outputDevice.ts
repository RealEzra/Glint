import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { sendAllTo } from "@/lib/local/outlets";
import { saveChosen, saveEqualizer, savedOutputs } from "@/lib/local/savedOutputs";
import { getAndroidBridge, isTauriRuntime } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** Headphones, speakers and so on. The browser's ids can change, so everything is saved by name. */
export interface Output {
  id: string;
  name: string;
  /** The name with what the browser adds to it. */
  label: string;
}

interface OutputState {
  /** Whether songs can be sent to another device than the system's. */
  canChoose: boolean;
  outputs: Output[];
  /** The device that someone picked, also while it's away. Null for the system's. */
  chosen: string | null;
  /** The one that songs come out of right now. Null while that isn't known. */
  current: string | null;
}

/** Not every system says when the sound moves to another device. */
const LOOK_EVERY_MS = 5000;

export const useOutputStore = create<OutputState>(() => ({ canChoose: false, outputs: [], chosen: savedOutputs().chosen, current: null }));

/** The browser adds the maker's number, or that it's Bluetooth. */
export const plainName = (label: string) => label.replace(/ \((?:[0-9a-f]{4}:[0-9a-f]{4}|Bluetooth)\)$/i, "");

/** Takes out the entries that only stand for another device, and finds out which one is the system's. */
export function readOutputs(devices: Pick<MediaDeviceInfo, "kind" | "deviceId" | "label" | "groupId">[]): { outputs: Output[]; usual: string | null } {
  const all = devices.filter((d) => d.kind === "audiooutput" && d.label);
  const real = all.filter((d) => d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications");
  // Its label is "Default - " and the name, in the system's language
  const stand = all.find((d) => d.deviceId === "default");
  const usual = stand && (real.filter((d) => stand.label.endsWith(d.label)).sort((a, b) => b.label.length - a.label.length)[0] ?? real.find((d) => d.groupId === stand.groupId));
  const outputs: Output[] = [];
  for (const { deviceId, label } of real) {
    const name = plainName(label);
    if (!outputs.some((o) => o.name === name)) outputs.push({ id: deviceId, name, label });
  }
  return { outputs, usual: usual ? plainName(usual.label) : null };
}

/** The equalizer goes with the device: what was set for one comes back with it. A new one starts with what's on. */
function arriveAt(name: string | null) {
  const { current } = useOutputStore.getState();
  if (!name || name === current) return;
  if (current) remember(current);
  useOutputStore.setState({ current: name });
  const own = savedOutputs().equalizers[name];
  if (!own) return remember(name);
  const app = useAppStore.getState();
  if (app.equalizerGains.some((db, i) => db !== own.gains[i])) app.setEqualizerGains(own.gains);
  if (app.equalizerOn !== own.on) app.setEqualizerOn(own.on);
}

function remember(name: string) {
  const { equalizerOn: on, equalizerGains: gains } = useAppStore.getState();
  saveEqualizer(name, { on, gains });
}

let looking = false;
async function look() {
  if (looking) return;
  looking = true;
  try {
    if (!useOutputStore.getState().canChoose) {
      arriveAt(getAndroidBridge()?.getOutputName?.() || (isTauriRuntime() && (await invoke<string | null>("get_output_device"))) || null);
      return;
    }
    const { outputs, usual } = readOutputs(await navigator.mediaDevices.enumerateDevices());
    useOutputStore.setState({ outputs });
    settle(usual);
  } catch {
    // It stays as it was
  } finally {
    looking = false;
  }
}

let usualNow: string | null = null;
function settle(usual = usualNow) {
  usualNow = usual;
  const { outputs, chosen } = useOutputStore.getState();
  const to = outputs.find((o) => o.name === chosen);
  sendAllTo(to?.id ?? "");
  arriveAt(to?.name ?? usual);
  tellMeters();
}

export function chooseOutput(name: string | null) {
  useOutputStore.setState({ chosen: name });
  saveChosen(name);
  settle();
}

let told: string | null = null;
/** The visualizer and the lights hear what the computer plays, so they have to listen where Glint's songs are. */
function tellMeters() {
  const { outputs, chosen, canChoose } = useOutputStore.getState();
  const label = usePlayerStore.getState().localActive ? outputs.find((o) => o.name === chosen)?.label ?? null : null;
  if (!canChoose || label === told) return;
  told = label;
  invoke("listen_to_output", { name: label }).catch(() => {});
}

let ready: Promise<void> | null = null;
/**
 * Finds out which devices there are. Browsers only tell their names, and only let a page pick one, with a permission.
 * On Windows the app gives its own page the one for speakers. The microphone's is never needed.
 */
export function findOutputs(): Promise<void> {
  return (ready ??= (async () => {
    const allowed = isTauriRuntime() && !getAndroidBridge() && (await invoke<boolean>("allow_output_choice").catch(() => false));
    const canChoose = allowed && "setSinkId" in AudioContext.prototype;
    useOutputStore.setState({ canChoose });
    if (canChoose) navigator.mediaDevices.addEventListener("devicechange", () => void look());
    await look();
    document.addEventListener("visibilitychange", () => document.hidden || void look());
    window.setInterval(() => usePlayerStore.getState().isPlaying && void look(), LOOK_EVERY_MS);
  })());
}

/** For the window that plays. Nothing is looked for until someone picked a device or uses the equalizer. */
export function followOutputs(): () => void {
  if (useOutputStore.getState().chosen || Object.keys(savedOutputs().equalizers).length > 0 || useAppStore.getState().equalizerOn) void findOutputs();
  const stops = [
    useAppStore.subscribe((now, before) => {
      const { current } = useOutputStore.getState();
      if (current && (now.equalizerOn !== before.equalizerOn || now.equalizerGains !== before.equalizerGains)) remember(current);
    }),
    usePlayerStore.subscribe((now, before) => {
      if (now.localActive !== before.localActive) tellMeters();
    }),
  ];
  return () => stops.forEach((stop) => stop());
}
