/** Answers for the native app in the web demo. Nothing leaves the page, and it's all forgotten when the page reloads. */
import { subscribeAudioFrame } from "@/lib/audio/systemAudioVisualizer";
import { DEMO_FOUND, demoDevice, demoLights, nextPreview } from "@/lib/demo/demoLights";
import { demoCover } from "@/lib/demo/demoLibrary";
import { askDemoServer, DEMO_SERVER, demoDetails } from "@/lib/demo/demoServer";
import type { LightKind, Lights } from "@/lib/lights/lights";
import { coverLightColors, WHITES } from "@/lib/lights/palette";
import { coverOnly } from "@/lib/server/serverSong";
import { hexToRgb } from "@/lib/visualizer/color";
import { usePlayerStore } from "@/store/playerStore";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const listeners = new Map<string, Set<(event: { payload: never }) => void>>();

export function listenDesktop<T>(event: string, heard: (event: { payload: T }) => void): () => void {
  const all = listeners.get(event) ?? new Set();
  listeners.set(event, all.add(heard));
  return () => void all.delete(heard);
}

function tell(event: string, payload: unknown) {
  listeners.get(event)?.forEach((heard) => heard({ payload: payload as never }));
}

let lights = demoLights();
let bands: number[] = [];
let stopPreview: (() => void) | null = null;

function startPreview(): () => void {
  const stopSound = subscribeAudioFrame((frame) => (bands = frame.bands));
  let cover: string | null | undefined;
  let colors = WHITES.map(hexToRgb);
  let shown: ReturnType<typeof nextPreview> = [];
  const id = window.setInterval(() => {
    const url = usePlayerStore.getState().track?.coverUrl ?? null;
    if (url !== cover) {
      cover = url;
      if (url) void coverLightColors(url).then((found) => found && cover === url && (colors = found.map(hexToRgb)));
    }
    shown = nextPreview(shown, { colors, bands, mode: matchMedia("(prefers-reduced-motion: reduce)").matches ? "calm" : lights.mode, brightness: lights.brightness, seconds: performance.now() / 1000 });
    tell("lights-preview", shown);
  }, 66);
  return () => {
    window.clearInterval(id);
    stopSound();
  };
}

let songFiles = { on: false, folder: "", template: "{artist} - {title}", keepLast: false };
let tools = { on: true, skip: false, network: false, key: "demo-key" };

type Args = Record<string, never>;
const COMMANDS: Record<string, (args: Args) => unknown> = {
  get_lights: () => lights,
  save_lights: ({ changes }) => (lights = changes as Lights),
  preview_lights: ({ on }) => {
    if (!on) stopPreview?.();
    stopPreview = on ? stopPreview ?? startPreview() : null;
  },
  find_lights: () => wait(900).then(() => DEMO_FOUND),
  add_light: ({ kind, address, again }) => wait(700).then(() => (lights = again ? { ...lights, devices: lights.devices.map((d) => (d.id === again ? { ...d, address: String(address) } : d)) } : { ...lights, enabled: lights.enabled || lights.devices.length === 0, devices: [...lights.devices, demoDevice(kind as LightKind)] })),
  remove_light: ({ id }) => (lights = { ...lights, devices: lights.devices.filter((d) => d.id !== id) }),
  refresh_light: () => wait(500).then(() => lights),
  test_light: () => null,
  cancel_add_light: () => null,

  get_stream_tools: () => tools,
  set_stream_tools: (args) => (tools = { ...tools, ...(args as object) }),
  reset_stream_key: () => (tools = { ...tools, key: `demo-key-${Math.floor(Math.random() * 9000) + 1000}` }),
  get_lan_addresses: () => [],
  sync_stream_requests: () => null,
  get_now_playing_files: () => songFiles,
  set_now_playing_files: (args) => (songFiles = { ...songFiles, ...(args as object) }),
  pick_now_playing_folder: () => ({ settings: (songFiles = { ...songFiles, on: true, folder: "C:\\Stream\\Song" }), replaces: [] }),
  use_now_playing_folder: () => songFiles,
  write_now_playing: () => null,

  // What someone types here is ignored
  get_music_server: () => DEMO_SERVER,
  test_music_server: () => wait(500).then(() => DEMO_SERVER),
  connect_music_server: () => wait(500).then(() => DEMO_SERVER),
  disconnect_music_server: () => null,
  connect_jam_server: () => wait(500).then(() => DEMO_SERVER),
  get_jam_server: () => null,
  disconnect_jam_server: () => null,
  ask_music_server: ({ method, params }) => askDemoServer(method, params),
  get_server_cover: ({ id }) => demoCover(coverOnly(id)),

  get_track_details: ({ path }) => demoDetails(path),
  // A laptop that only wakes up for the alarm while it's plugged in
  get_wake_info: () => ({ pluggedIn: true, onBattery: false }),
  open_wake_settings: () => null,
  get_problem_report: () => "Glint problem report\nWeb demo\n\nThe demo keeps no log. In the app, errors show up here.\n",
  get_local_lyrics: () => ({ file: null, tags: null }),
  // Nothing leaves the demo
  get_lyrics_puzzle: () => ({ status: 200, body: JSON.stringify({ prefix: "demo", target: `00000FFF${"0".repeat(56)}` }) }),
  publish_lyrics: () => wait(500).then(() => ({ status: 201, body: "" })),
};

export async function answerDesktop<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const answer = COMMANDS[command];
  if (!answer) throw new Error("This part of Glint only works in the desktop app.");
  return (await answer(args as Args)) as T;
}
