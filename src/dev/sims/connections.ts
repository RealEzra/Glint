import { playMadeUp } from "@/dev/sims/song";
import { page, say } from "@/dev/sims/show";
import type { Sim } from "@/dev/sims/types";
import { dropSockets, network } from "@/lib/dev/record";
import { setRule } from "@/lib/dev/rules";
import { beginSimulation } from "@/lib/dev/simulating";
import { resumeCovers } from "@/lib/server/request";
import { useServerStore } from "@/store/serverStore";
import { setAvailableUpdate } from "@/store/updateStore";

/** What the app itself asks the internet or a music server. The page's own requests are changed in record.ts. */
const MUSIC_SERVER = /^(ask_music_server|get_server_cover|test_music_server|connect_music_server|connect_jam_server)$/;
const INTERNET = /^(translate_lyrics|publish_lyrics|get_lyrics_puzzle|check_for_update|install_update|download_soloist)$/;
const LRCLIB = /^https:\/\/lrclib\.net\//;

const SERVER_PROBLEMS = {
  offline: "Your music server can't be reached. Check that it's on and connected to your network.",
  denied: "Your music server didn't accept the name or password. Connect to it again in Settings.",
  missing: "Your music server doesn't have this any more.",
  other: "Your music server answered with an error.",
} as const;
type ServerProblem = keyof typeof SERVER_PROBLEMS;

/** One at a time: being offline and slow at once makes no sense. */
function connection(name: string, begin: () => void) {
  beginSimulation({
    id: "connection", name,
    stop: () => {
      const wasOffline = network.offline;
      Object.assign(network, { offline: false, slowMs: 0 });
      setRule("internet", null);
      setRule("connection-server", null);
      resumeCovers();
      if (wasOffline) window.dispatchEvent(new Event("online"));
    },
  });
  begin();
}

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const WORDS = "These words have no times\nSo they can't move along\nThey only stand here\nFor as long as the song";

const group = "Connections" as const;
export const CONNECTION_SIMS: Sim[] = [
  {
    id: "offline", group, name: "No internet", about: "Songs that are open already play on.",
    run: () => connection("No internet", () => {
      network.offline = true;
      setRule("internet", INTERNET, { fail: "You're offline. Check your internet connection." });
      setRule("connection-server", MUSIC_SERVER, { fail: { kind: "offline", message: SERVER_PROBLEMS.offline } });
      dropSockets();
      // Glint waits for the browser's own word before it tries again
      window.dispatchEvent(new Event("offline"));
    }),
  },
  {
    id: "slow", group, name: "Slow internet", choices: [{ id: "2000", name: "2 seconds" }, { id: "8000", name: "8 seconds" }, { id: "30000", name: "30 seconds" }],
    run: (ms) => connection("Slow internet", () => {
      network.slowMs = Number(ms);
      setRule("internet", INTERNET, { slowMs: Number(ms) });
      setRule("connection-server", MUSIC_SERVER, { slowMs: Number(ms) });
      say("Everything that Glint loads from the internet is slow now. Look for lyrics, for example.");
    }),
  },
  {
    id: "server", group, name: "Music server has a problem",
    choices: [{ id: "offline", name: "It's down" }, { id: "denied", name: "Wrong password" }, { id: "missing", name: "The song is gone" }, { id: "other", name: "Another error" }],
    run: (kind) => {
      if (!useServerStore.getState().server) throw new Error("No music server is connected. Connect one in Settings first.");
      beginSimulation({ id: "server", name: "Music server", stop: () => { setRule("server", null); resumeCovers(); } });
      setRule("server", MUSIC_SERVER, { fail: { kind, message: SERVER_PROBLEMS[kind as ServerProblem] } });
      // What was loaded before is still shown, so it has to be asked again
      page({ type: "home" });
      setTimeout(() => page({ type: "library", page: { kind: "server", page: { kind: "albums" } } }), 50);
    },
  },
  {
    id: "lyrics", group, name: "Lyrics", choices: [{ id: "none", name: "Not found" }, { id: "plain", name: "Without times" }, { id: "instrumental", name: "Instrumental" }, { id: "down", name: "LRCLIB is down" }],
    run: (what) => {
      // A name of its own each time, since answers are kept
      const title = `Nobody Wrote This Down ${Math.floor(Math.random() * 9000) + 1000}`;
      const artist = "The Blank Pages";
      beginSimulation({ id: "lyrics", name: "Lyrics", stop: () => void (network.answers = null) });
      network.answers = (url) => {
        if (!LRCLIB.test(url)) return null;
        if (what === "down") return answer({ message: "Busy" }, 503);
        if (what === "none") return url.includes("/search") ? answer([]) : answer({ message: "Not found" }, 404);
        const found = { id: 1, trackName: title, artistName: artist, duration: 200, instrumental: what === "instrumental", plainLyrics: what === "plain" ? WORDS : null, syncedLyrics: null };
        return answer(url.includes("/search") ? [found] : found);
      };
      playMadeUp({ title, artist, durationMs: 200_000 });
    },
  },
  {
    id: "update", group, name: "A new version is available", about: "Installing it does nothing.",
    run: () => {
      beginSimulation({ id: "update", name: "New version", stop: () => { setRule("update", null); setAvailableUpdate(null); } });
      // Or the real one would be installed
      setRule("update", /^(check_for_update|install_update)$/, { slowMs: 2500, answer: (_, command) => (command === "install_update" ? false : "99.0.0") });
      setAvailableUpdate({ version: "99.0.0" });
    },
  },
  {
    id: "saving", group, name: "There's no room left to save", changesData: true,
    run: () => {
      const proto = Object.getPrototypeOf(localStorage) as Storage;
      const { setItem } = proto;
      beginSimulation({ id: "saving", name: "No room left", stop: () => { proto.setItem = setItem; setRule("saving", null); } });
      proto.setItem = () => { throw new DOMException("There's no room left. (simulated)", "QuotaExceededError"); };
      setRule("saving", /^(save_queue|save_playlists|write_backup|save_file)$/, { fail: "There is not enough space on the disk." });
      say("Nothing can be saved now. Change a playlist or a setting to see what happens.");
    },
  },
];
