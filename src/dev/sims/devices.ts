import { say } from "@/dev/sims/show";
import type { Sim } from "@/dev/sims/types";
import type { PairingInfo, ServerInfo } from "@/components/settings/PairedDevices";
import { answer, openLibrary } from "@/hooks/useSharedLibrary";
import type { RemoteBrowse, RemoteRequest, StreamCommand } from "@/lib/companion/protocol";
import { recorder } from "@/lib/dev/record";
import { redact } from "@/lib/dev/redact";
import { setRule } from "@/lib/dev/rules";
import { beginSimulation } from "@/lib/dev/simulating";
import { pretend } from "@/lib/ipc";
import type { LightDevice, Lights } from "@/lib/lights/lights";
import { isMainWindow } from "@/lib/runtime";
import { type SettingsTab, useAppStore } from "@/store/appStore";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";
import { useStreamStore } from "@/store/streamStore";

const settings = (tab: SettingsTab) => useAppStore.getState().navigate({ type: "settings", tab });

const BUTTONS = [
  { id: "toggle_play", name: "Play or pause" }, { id: "next", name: "Next" }, { id: "previous", name: "Previous" },
  { id: "toggle_shuffle", name: "Shuffle" }, { id: "cycle_repeat", name: "Repeat" }, { id: "quiet", name: "Volume to 20%" },
] as const;

/** The same message that the app sends for a TV remote, a phone or the keyboard's media keys. */
function press(button: string) {
  const command = button === "quiet" ? { action: "set_volume", volume: 20 } : { action: button };
  if (pretend("glint-control", command)) return;
  // The demo has no app that could send it
  const { togglePlay, nextTrack, previousTrack, toggleShuffle, cycleRepeat, setVolume } = usePlayerStore.getState();
  const does: Record<string, () => unknown> = { toggle_play: togglePlay, next: nextTrack, previous: previousTrack, toggle_shuffle: toggleShuffle, cycle_repeat: cycleRepeat, quiet: () => setVolume(20) };
  void does[button]?.();
}

/** One for all of them, since each makes up its own names for the songs. */
let library: ReturnType<typeof openLibrary> | null = null;

/** What another device would get. It shows in Logs. */
async function askAs(who: string, request: RemoteRequest): Promise<object> {
  const done = recorder.begin({ area: "tools", text: `${who} asks: ${request.type}`, details: { sent: redact(request) } });
  try {
    const said = await answer((library ??= openLibrary()), request);
    done({ details: { answer: redact(said) } });
    return said;
  } catch (problem) {
    done({ failed: true, details: { problem: redact(problem) } });
    throw problem;
  }
}

const ASKS: Record<string, { name: string; request: RemoteRequest }> = {
  queue: { name: "Up next", request: { type: "queue", offset: 0, limit: 20 } },
  songs: { name: "All songs", request: { type: "browse", list: "songs", offset: 0, limit: 60 } },
  search: { name: "A search for “the”", request: { type: "browse", list: "songs", search: "the", offset: 0, limit: 60 } },
  playlists: { name: "Playlists", request: { type: "browse", list: "playlists", offset: 0, limit: 60 } },
  requests: { name: "Song requests", request: { type: "requests" } },
  gone: { name: "A song that's gone", request: { type: "cover", id: "not-there" } },
};

const VIEWERS = ["pixel_moth", "lena_live", "quietfox", "a_viewer_with_a_very_long_name"];

/** Waits for the streamer to accept it, whatever the rules are. */
async function requestSong() {
  const { tracks, init } = useLibraryStore.getState();
  if (tracks.length === 0) await init();
  const songs = useLibraryStore.getState().tracks;
  const track = songs[Math.floor(Math.random() * songs.length)];
  if (!track) throw new Error("There are no songs in the library to request.");
  const user = VIEWERS[Math.floor(Math.random() * VIEWERS.length)];
  const id = `dev-${crypto.randomUUID()}`;
  useStreamStore.setState((s) => ({ requests: [...s.requests, { id, user, track, state: "asking" }] }));
  const before = simulatedRequests;
  simulatedRequests = [...before, id];
  if (before.length === 0) {
    beginSimulation({
      id: "requests", name: "Song requests",
      stop: () => {
        const ours = new Set(simulatedRequests);
        simulatedRequests = [];
        useStreamStore.setState((s) => ({ requests: s.requests.filter((r) => !ours.has(r.id)) }));
      },
    });
  }
  say(`${user} requested “${track.title}”. Accept it in Settings > Chat and requests.`);
}
let simulatedRequests: string[] = [];

const DAY = 86_400_000;
/** Shown in Settings as if they were paired. What's changed there only changes here. */
function pairedDevices() {
  let info: PairingInfo = {
    allowAll: false, link: "http://192.168.1.20:8765/#pair=made-up", code: "123456",
    devices: [
      { id: "dev-phone", name: "Maya's phone", addedAt: Date.now() - 40 * DAY, lastUsed: Date.now() - 60_000, may: { requests: true, lights: false, effects: true } },
      { id: "dev-tv", name: "Living room TV", addedAt: Date.now() - 200 * DAY, lastUsed: Date.now() - 3 * DAY, may: { requests: false, lights: false, effects: false } },
      { id: "dev-old", name: "A tablet with quite a long name that somebody typed", addedAt: Date.now() - 700 * DAY, lastUsed: Date.now() - 400 * DAY, may: { requests: false, lights: true, effects: false } },
    ],
  };
  beginSimulation({ id: "paired", name: "Paired devices", stop: () => setRule("paired", null) });
  setRule("paired", /^(get_pairing|remove_paired_devices|set_device_permissions|set_allow_all_devices|create_pairing_link)$/, {
    answer: (args, command) => {
      if (command === "remove_paired_devices") info = { ...info, devices: args.id ? info.devices.filter((d) => d.id !== args.id) : [] };
      if (command === "set_device_permissions") info = { ...info, devices: info.devices.map((d) => (d.id === args.id ? { ...d, may: args.may as typeof d.may } : d)) };
      if (command === "set_allow_all_devices") info = { ...info, allowAll: args.allow === true };
      return command === "create_pairing_link" ? info.link : info;
    },
  });
}

const LAMPS: Record<string, { name: string; change: (lights: Lights) => Lights }> = {
  work: { name: "They work", change: (l) => l },
  lost: { name: "One can't be reached", change: (l) => ({ ...l, devices: l.devices.map((d, i): LightDevice => (i === 0 ? { ...d, status: { state: "problem", message: "It can't be reached. Check that it's on." } } : d)) }) },
  waiting: { name: "Still connecting", change: (l) => ({ ...l, devices: l.devices.map((d): LightDevice => ({ ...d, status: { state: "connecting", message: null } })) }) },
  silent: { name: "No sound arrives", change: (l) => ({ ...l, hears: false }) },
  none: { name: "None yet", change: (l) => ({ ...l, devices: [] }) },
};

async function lamps(what: string) {
  const { answerDesktop } = await import("@/lib/demo/demoDesktop");
  const { demoLights } = await import("@/lib/demo/demoLights");
  // No lamp in someone's room hears of this: every command about lights is answered here
  await answerDesktop("save_lights", { changes: demoLights() });
  beginSimulation({ id: "lamps", name: "Lights", stop: () => { setRule("lamps", null); void answerDesktop("save_lights", { changes: demoLights() }); } });
  setRule("lamps", /^((get|save|preview|find)_lights|(add|remove|refresh|test|cancel_add)_light|set_lights_\w+)$/, {
    answer: async (args, command) => {
      if (command.startsWith("set_lights_")) return null;
      const said = await answerDesktop<unknown>(command, args);
      return command === "get_lights" ? LAMPS[what].change(said as Lights) : said;
    },
  });
  // It asks again when it opens
  useAppStore.getState().navigate({ type: "home" });
  setTimeout(() => settings("lights"), 50);
}

const SERVER_STATES: { id: ServerInfo["state"]; name: string }[] = [
  { id: "portTaken", name: "The port is taken" }, { id: "thisComputerOnly", name: "Only this computer" }, { id: "failed", name: "It didn't start" }, { id: "starting", name: "Still starting" },
];

const group = "Devices" as const;
export const DEVICE_SIMS: Sim[] = [
  { id: "press", group, name: "A button somewhere else", about: "TV remote, phone or hotkey. It controls what really plays.", choices: BUTTONS, run: press },
  {
    id: "phone-asks", group, name: "A phone asks for something", about: "The answer is in Logs.", choices: Object.entries(ASKS).map(([id, { name }]) => ({ id, name })),
    run: async (what) => {
      const said = (await askAs("A phone", ASKS[what].request)) as { items?: unknown[]; cover?: unknown };
      say(`The phone got ${said.items ? `${said.items.length} ${said.items.length === 1 ? "entry" : "entries"}` : said.cover === null ? "nothing, as it should" : "an answer"}. All of it is in Logs.`);
    },
  },
  {
    id: "guest", group, name: "A guest adds a song", about: "While you play from the library.", changesData: true,
    run: async () => {
      const { items } = (await askAs("A guest", { type: "browse", list: "songs", offset: 0, limit: 60 })) as RemoteBrowse;
      const song = items[Math.floor(Math.random() * items.length)];
      if (!song) throw new Error("There are no songs in the library to add.");
      await askAs("A guest", { type: "guestAdd", id: song.id });
    },
  },
  { id: "request", group, name: "A viewer requests a song", about: "It waits for you to accept it.", run: requestSong },
  {
    id: "chat", group, name: "A chat command", choices: [{ id: "song", name: "!song" }, { id: "previous", name: "!previous" }, { id: "next", name: "!next" }, { id: "requests", name: "!requests" }],
    run: async (command) => {
      const { say: text } = (await askAs("Chat", { type: "stream", command: command as StreamCommand, user: "pixel_moth", text: "" })) as { say: string };
      say(text ? `Chat would read: ${text}` : "Chat would read nothing.");
    },
  },
  { id: "paired", group, name: "Three paired devices", about: "In Settings.", here: isMainWindow, run: () => { pairedDevices(); settings("deskthing"); } },
  {
    id: "local-server", group, name: "Other devices can't connect", choices: SERVER_STATES, here: isMainWindow,
    run: (state) => {
      beginSimulation({ id: "local-server", name: "Connecting devices", stop: () => setRule("local-server", null) });
      setRule("local-server", /^(get_server_status|retry_server)$/, { answer: (_, command) => (command === "retry_server" ? null : { state, reason: "Simulated." }) });
      settings("deskthing");
    },
  },
  { id: "lamps", group, name: "Lights", about: "Made-up lamps. Yours stay as they are.", choices: Object.entries(LAMPS).map(([id, { name }]) => ({ id, name })), run: lamps },
];
