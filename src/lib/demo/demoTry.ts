/** What the demo's Try menu does. Each one opens a feature with something in it already. */
import { DEMO_LIBRARY } from "@/lib/demo/demoLibrary";
import { DEMO_TRANSLATOR } from "@/lib/lyrics/translate";
import { revealSoon } from "@/lib/revealSetting";
import { TEMPLATES } from "@/lib/visualizer/templates";
import { type SettingsTab, useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";
import { useStreamStore } from "@/store/streamStore";
import { useTranslationStore } from "@/store/translationStore";

const app = () => useAppStore.getState();
const settings = (tab: SettingsTab) => app().navigate({ type: "settings", tab });

const reveal = (id: string) => revealSoon(id, { block: "start" });

/** Playing from the library, so there's an Up next for requests to join. */
async function playLibrary(first: string) {
  if (usePlayerStore.getState().track?.title === first && usePlayerStore.getState().localActive) return;
  const at = DEMO_LIBRARY.findIndex((t) => t.title === first);
  await usePlayerStore.getState().playLocalTracks([...DEMO_LIBRARY.slice(at), ...DEMO_LIBRARY.slice(0, at)], { shuffle: false, undo: false });
}

export function tryVisualizers() {
  const { make } = TEMPLATES.find((t) => t.name === "Hyper Tunnel")!;
  const id = "demo-tunnel";
  if (!app().customVisualizers.some((v) => v.id === id)) app().upsertCustomVisualizer({ ...make(), id });
  app().setActiveCustomVisualizerId(id);
  settings("visualizer");
  reveal("setting-visualizer-studio");
}

export const tryLights = () => settings("lights");
export const tryServer = () => app().navigate({ type: "library", page: { kind: "server", page: { kind: "albums" } } });

const REQUESTS = [["pixel_moth", "Coin Slot Hearts"], ["lena_live", "Deep Current"], ["quietfox", "Sunday Shoes"]] as const;

export async function tryRequests() {
  settings("chat");
  await playLibrary("Golden Hour Horizon");
  const stream = useStreamStore.getState();
  if (stream.requests.length > 0) return reveal("setting-song-requests");
  for (const [i, [user, title]] of REQUESTS.entries()) {
    const track = DEMO_LIBRARY.find((t) => t.title === title);
    if (!track) continue;
    if (i < REQUESTS.length - 1) await stream.add(user, track);
    // One that waits for the streamer to accept it
    else useStreamStore.setState((s) => ({ requests: [...s.requests, { id: crypto.randomUUID(), user, track, state: "asking" }] }));
  }
  reveal("setting-song-requests");
}

export async function tryTranslation() {
  app().setRomanizedLyrics("below");
  useTranslationStore.getState().change({ on: true, server: DEMO_TRANSLATOR, apiKey: "", target: "en" });
  await playLibrary("夜の海");
  app().navigate({ type: "lyrics" });
}

export const playForDetails = () => playLibrary("Golden Hour Horizon");
