/** A Jam that only exists in this window. The real room runs in it, so it behaves like one on the server. */
import { isMadeUp } from "@/dev/scenarios";
import { mayChangeData } from "@/dev/sims/allowed";
import { Stopped, until } from "@/dev/sims/show";
import { MADE_UP } from "@/dev/sims/song";
import type { Sim } from "@/dev/sims/types";
import { beginSimulation, endSimulation } from "@/lib/dev/simulating";
import { DemoJam } from "@/lib/jam/demoJam";
import { DUEL_THEMES } from "@/lib/jam/duel";
import { CLOSED, type CloseReason, newCode, REACTIONS } from "@/lib/jam/protocol";
import type { JamSocket } from "@/lib/jam/connection";
import { useJamPlayed } from "@/store/jamPlayedStore";
import { useJamStore } from "@/store/jamStore";
import { useAppStore } from "@/store/appStore";
import { useLibraryStore } from "@/store/libraryStore";

const ID = "jam";
let jam: DemoJam | null = null;

async function start(friendHosts: boolean) {
  const { tracks, init } = useLibraryStore.getState();
  // Songs that are here play like in a real Jam, which changes Up next. With someone's own data, the friends only have songs that don't exist.
  const own = mayChangeData();
  if (own && tracks.length === 0) await init();
  const real = own ? useLibraryStore.getState().tracks.filter((t) => t.durationMs > 30_000 && !isMadeUp(t)) : [];
  const songs = real.length > 0 ? real : MADE_UP;
  endSimulation(ID);
  if (useJamStore.getState().phase !== "off") throw new Error("Leave the Jam that's on first.");
  const played = useJamPlayed.getState();
  const made = new DemoJam(songs, friendHosts);
  beginSimulation({
    id: ID, name: "A Jam with made-up friends", music: true,
    stop: () => {
      jam = null;
      useJamStore.getState().leave();
      useJamPlayed.setState(played);
    },
  });
  jam = made;
  useAppStore.getState().navigate({ type: "jam" });
  useJamStore.getState().pretend(made.code, () => made.open(), own && !friendHosts);
}

/** The made-up Jam that's on, or a new one once the friends are there and play something. */
async function here(): Promise<DemoJam> {
  if (jam && useJamStore.getState().phase !== "off") return jam;
  await start(false);
  const ready = await until(() => !jam || (useJamStore.getState().members.length > 3 && useJamStore.getState().now));
  if (!jam) throw new Stopped();
  if (!ready) throw new Error("The Jam with made-up friends didn't start.");
  return jam;
}

/** What a server does that doesn't let someone in. */
function closedDoor(why: CloseReason): JamSocket {
  const socket: JamSocket = { send: () => {}, close: () => {}, onopen: null, onmessage: null, onclose: null };
  setTimeout(() => socket.onclose?.({ code: CLOSED[why] }), 600);
  return socket;
}

const REFUSALS: { id: CloseReason | "offline"; name: string }[] = [
  { id: "full", name: "It's full" }, { id: "locked", name: "It's locked" }, { id: "unknown", name: "There's no such Jam" },
  { id: "outdated", name: "Another version" }, { id: "offline", name: "No connection" },
];
const ENDINGS: { id: CloseReason; name: string }[] = [
  { id: "ended", name: "The host ends it" }, { id: "removed", name: "You're removed" }, { id: "flood", name: "Too many messages" }, { id: "elsewhere", name: "Joined elsewhere" },
];

const group = "Jam" as const;
export const JAM_SIMS: Sim[] = [
  {
    id: "jam-start", group, name: "Jam with made-up friends", about: "They add songs, vote and react by themselves.",
    choices: [{ id: "you", name: "You're the host" }, { id: "friend", name: "A friend is the host" }],
    run: (host) => start(host === "friend"),
  },
  { id: "jam-join", group, name: "Someone joins", run: async () => { if (!(await here()).addFriend()) throw new Error("This Jam is full."); } },
  { id: "jam-fill", group, name: "It fills up", about: "16 people.", run: async () => { const now = await here(); while (now.addFriend()); } },
  { id: "jam-leave", group, name: "Someone leaves", run: async () => { if (!(await here()).removeFriend()) throw new Error("No friends are left."); } },
  { id: "jam-song", group, name: "Someone adds a song", run: async () => (await here()).addSong() },
  { id: "jam-vote", group, name: "Everyone votes to skip", run: async () => (await here()).everyFriend(() => ({ type: "vote", on: true })) },
  { id: "jam-react", group, name: "Everyone reacts", run: async () => (await here()).everyFriend(() => ({ type: "react", reaction: REACTIONS[Math.floor(Math.random() * REACTIONS.length)] })) },
  {
    id: "jam-score", group, name: "Everyone scores the song", about: "While the aux is passed around.",
    choices: [5, 4, 3, 2, 1].map((n) => ({ id: String(n), name: `${n} ${n === 1 ? "star" : "stars"}` })),
    run: async (stars) => {
      const now = await here();
      if (!useJamStore.getState().aux) throw new Error("Turn on “Pass the aux” in the Jam first.");
      now.everyFriend((song) => ({ type: "score", id: song ?? 0, stars: Number(stars) }));
    },
  },
  {
    id: "jam-tie", group, name: "Two people are first together", about: "While the aux is passed around. Until the next news from the Jam.",
    run: async () => {
      await here();
      const { aux, members } = useJamStore.getState();
      if (!aux) throw new Error("Turn on “Pass the aux” in the Jam first.");
      const board = members.slice(0, 3).map(({ id, name }, i) => ({ id, name, songs: 2, stars: i === 2 ? 3.5 : 4.5 }));
      useJamStore.setState({ aux: { ...aux, board } });
    },
  },
  {
    id: "jam-duel", group, name: "A song duel begins",
    choices: [{ id: "you", name: "You're in it" }, { id: "others", name: "You vote" }],
    run: async (who) => {
      await here();
      const { you, members, send } = useJamStore.getState();
      const friends = members.filter((m) => m.here && m.id !== you).map((m) => m.id);
      const by = who === "you" ? [you, friends[0]] : friends;
      if (friends.length < 2 || by[0] === null) throw new Error("This needs two friends in the Jam.");
      send({ type: "duel", theme: DUEL_THEMES[Math.floor(Math.random() * DUEL_THEMES.length)], by: [by[0], by[1]!] });
    },
  },
  {
    id: "jam-lost", group, name: "Connection is lost", choices: [{ id: "5", name: "For 5 seconds" }, { id: "30", name: "For 30 seconds" }, { id: "300", name: "For good" }],
    run: async (seconds) => (await here()).disconnect(Number(seconds) * 1000),
  },
  { id: "jam-end", group, name: "It's over for you", choices: ENDINGS, run: async (why) => (await here()).end(why as CloseReason) },
  {
    id: "jam-refused", group, name: "Can't join", choices: REFUSALS,
    run: (why) => {
      endSimulation(ID);
      useAppStore.getState().navigate({ type: "jam" });
      useJamStore.getState().pretend(newCode(), () => {
        if (why === "offline") throw new Error("There's no connection.");
        return closedDoor(why as CloseReason);
      }, false);
    },
  },
];
