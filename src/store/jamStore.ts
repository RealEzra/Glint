import { create } from "zustand";
import { JamClock } from "@/lib/jam/clock";
import { openAndroidSocket } from "@/lib/jam/androidSocket";
import { type Ending, JamConnection, type JamSocket } from "@/lib/jam/connection";
import { DemoJam } from "@/lib/jam/demoJam";
import { type CopySource, type FollowState, isGlintCopy, JamFollower } from "@/lib/jam/follow";
import { accountInLink, type GuestAccount } from "@/lib/jam/guestServer";
import { inFileOrder, roomFor } from "@/lib/jam/pickMany";
import { GlintPlayer, type OwnCopy, toShared } from "@/lib/jam/player";
import {
  cleanName,
  type ClientMessage,
  DEFAULT_SETTINGS,
  djOf,
  isCode,
  type JamSong,
  type JamState,
  jamLink,
  positionAt,
  type Reaction,
  readCode,
  readSong,
  type Refusal,
  type ServerMessage,
} from "@/lib/jam/protocol";
import type { LocalTrack } from "@/lib/local/types";
import { invoke } from "@/lib/ipc";
import { getAndroidBridge, isDemoMode } from "@/lib/runtime";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { readServerPath } from "@/lib/server/serverSong";
import { usePlayerStore } from "@/store/playerStore";
import { useServerStore } from "@/store/serverStore";

/** Only while Glint is developed, to try another server. The demo uses it too then, instead of made-up friends. */
const OTHER_RELAY = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_JAM_RELAY;
const RELAY = OTHER_RELAY ?? "https://glintmedia.app";
/** The friends in this Jam are made up. */
export const isDemoJam = () => isDemoMode() && !OTHER_RELAY;
/** The dev tools made up this Jam. Nothing about it is kept, or the next start would look for it on the real server. */
let pretended = false;
export const isMadeUpJam = () => pretended || isDemoJam();
const NAME_KEY = "glint_jam_name";
/** Only until the window closes, so opening Glint tomorrow doesn't start to play a friend's music. */
const PLACE_KEY = "glint_jam_place";

export const JAM_PROBLEMS: Record<Ending | "code" | "start" | "busy", string> = {
  ended: "This Jam has ended.",
  removed: "The host removed you from this Jam.",
  unknown: "There's no Jam with this code. Check it, or ask for a new one. Jams end 10 minutes after the last person leaves.",
  full: "This Jam is full. Up to 16 people can listen together.",
  locked: "The host has locked this Jam, so nobody new can join right now.",
  flood: "You were disconnected because too much was sent at once. You can join again.",
  elsewhere: "You joined this Jam in another window.",
  outdated: "This Jam needs another version of Glint. Update Glint, and ask your friends to update too.",
  invalid: "The Jam server didn't answer as expected. Try again.",
  offline: "The Jam server can't be reached. Check your internet connection and try again.",
  code: "That isn't a Jam code or link. A code has 8 letters and numbers, such as ABCD-2345.",
  start: "A Jam can't be started right now. Try again in a moment.",
  busy: "You started or joined several Jams in a short time. Wait a minute and try again.",
};

/** After these, the same place is still there for a while, or someone may let them in again. */
const CAN_RETURN: Ending[] = ["flood", "offline", "full", "invalid"];

const REFUSED: Record<Refusal, string> = {
  "not-allowed": "Only the host can do that.",
  "queue-full": "The Jam's queue is full. Wait until some songs have played.",
  "too-many-songs": "You already have 30 songs waiting. Wait until some have played.",
  "too-fast": "That's a bit fast. Wait a moment.",
};

export interface ShownReaction {
  id: number;
  /** Who sent it. */
  by: number;
  name: string;
  reaction: Reaction;
}

const EMPTY: JamState = { members: [], host: null, queue: [], now: null, votes: [], votesNeeded: 1, settings: DEFAULT_SETTINGS, aux: null, duel: undefined, effects: undefined };
const NOT_FOLLOWING: FollowState = { songId: null, has: "looking", source: null, following: "jam" };

export type JamPhase = "off" | "joining" | "on" | "reconnecting";

interface JamStore extends JamState {
  /** Asked for once, and only shared with the people in a Jam. */
  name: string;
  phase: JamPhase;
  /** Why it didn't work or is over. */
  problem: string | null;
  code: string | null;
  /** Whether the code can be seen. It starts hidden in every Jam, for people who show their screen. */
  codeShown: boolean;
  showCode: (on: boolean) => void;
  /** The Jam that this person fell out of, to join it again. */
  lost: string | null;
  you: number | null;
  follow: FollowState;
  reactions: ShownReaction[];
  /** What this person gave the song with this ID, while the aux is passed around. */
  given: { song: number; stars: number } | null;
  /** What this person voted for in the song duel that ends then. */
  duelVote: { until: number; side: 0 | 1 } | null;
  /** The person's own Up next from before the Jam, to go back to. */
  before: LocalTrack[] | null;
  /** The Join button on their Discord profile. Off again with each new Jam, because anyone who sees it can join. */
  onDiscord: boolean;

  setName: (name: string) => void;
  start: () => Promise<void>;
  join: (typed: string) => void;
  /** Takes the place again after the window was reloaded. */
  resume: () => void;
  leave: () => void;
  dismissProblem: () => void;
  /** The code from a link that someone opened. They still have to join. */
  invited: string | null;
  invite: (code: string | null, account?: GuestAccount | null) => void;
  /** The guest account on this person's server that goes into the link. Only until the Jam is over. */
  shared: GuestAccount | null;
  share: (account: GuestAccount | null) => void;
  /** The account from a friend's link. Glint only signs in when the person says yes. */
  offered: GuestAccount | null;
  /** Throws a ServerError that can be shown. */
  takeOffer: () => Promise<void>;
  /** Also leaves the friend's server again. */
  refuseOffer: () => void;
  /** False when it couldn't be sent, and then the person has been told. */
  send: (message: ClientMessage) => boolean;
  add: (tracks: LocalTrack[]) => void;
  /** Files and folders from this computer. Returns why it didn't work, or null. */
  openFiles: (paths: string[]) => Promise<string | null>;
  /** What someone opened, until they say which of it goes into the Jam. */
  chosen: LocalTrack[] | null;
  choose: (files: LocalTrack[] | null) => void;
  /** The song that plays right now, from whichever app. */
  addPlaying: () => void;
  /** To the next song, for everyone. */
  skip: () => void;
  /** Votes, or takes the vote back. */
  vote: () => void;
  react: (reaction: Reaction) => void;
  /** Gives the song that plays 1 to 5 stars. */
  score: (stars: number) => void;
  voteDuel: (side: 0 | 1) => void;
  dropReaction: (id: number) => void;
  rejoin: () => void;
  /** For the dev tools: a Jam that isn't on the server. `starts` brings along the song that plays. */
  pretend: (code: string, open: () => JamSocket, starts: boolean) => void;
  playBefore: () => void;
  setOnDiscord: (on: boolean) => void;
  /** The DJ holds the song still or turns it back, so it's nowhere near its place. */
  rests: (on: boolean) => void;
  /** Where the Jam's song is right now, in milliseconds. */
  position: () => number;
  /** How long it is until a moment in the server's time, in milliseconds. */
  timeLeft: (until: number) => number;
}

function read(storage: "localStorage" | "sessionStorage", key: string): string {
  try {
    return globalThis[storage]?.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function write(storage: "localStorage" | "sessionStorage", key: string, value: string | null) {
  try {
    if (value === null) globalThis[storage]?.removeItem(key);
    else globalThis[storage]?.setItem(key, value);
  } catch {
    // Storage is full or blocked, so it's asked again next time
  }
}

export const isJamOn = (s: Pick<JamStore, "phase">) => s.phase === "on" || s.phase === "reconnecting";
export const isHost = (s: Pick<JamStore, "you" | "host">) => s.you !== null && s.you === s.host;
const roleOf = (s: Pick<JamStore, "you" | "members">) => s.members.find((m) => m.id === s.you)?.role;
/** The host, and who the host made a co-host. */
export const helpsHost = (s: Pick<JamStore, "you" | "host" | "members">) => isHost(s) || roleOf(s) === "cohost";
/** Each person's songs play in turn, so nobody can move them. */
export const inTurn = (s: Pick<JamStore, "settings">) => s.settings.turns || Boolean(s.settings.aux);
/** Whether this person may pause, skip and seek for everyone. */
export const hasControls = (s: Pick<JamStore, "you" | "host" | "settings" | "members">) => helpsHost(s) || s.settings.everyoneControls;
export const canAdd = (s: Pick<JamStore, "you" | "host" | "settings" | "members">) => helpsHost(s) || (!s.settings.hostAdds && roleOf(s) !== "listener");
/** Whether this person's effects are for everyone. */
export const isDj = (s: Pick<JamStore, "you" | "host" | "settings" | "members" | "now">) => s.you !== null && djOf(s) === s.you;
export const hasEffects = (s: JamStore) => isDj(s) || s.settings.everyoneEffects;
/** In a Jam where someone else has the effects. */
export const effectsLocked = (s: JamStore) => s.effects !== undefined && isJamOn(s) && !hasEffects(s);
/** Null without a Jam, or in one whose server doesn't know about it. */
export const djName = (s: JamStore): string | null => {
  const dj = s.effects && isJamOn(s) ? djOf(s) : null;
  return s.members.find((m) => m.id === dj)?.name ?? null;
};

/** The server takes 30 messages at once, and then 5 a second. This leaves room for everything else. */
const ADD_AT_ONCE = 10;
const ADD_EVERY_MS = 250;
/** This many files go in without a question. */
const FEW_FILES = 3;
/** Holding an arrow key on the seek bar seeks many times a second. The others only hear where it ends. */
const SEEK_REST_MS = 200;
/** A skip that nothing came of in this time can be asked for again. */
const SKIP_ANSWER_MS = 2000;
const MAX_REACTIONS = 24;
/** A phone in a pocket may sleep after this long without music, so a forgotten Jam doesn't empty its battery. */
const REST_AFTER_MS = 30 * 60_000;

export const useJamStore = create<JamStore>((set, get) => {
  let connection: JamConnection | null = null;
  let player: GlintPlayer | null = null;
  let follower: JamFollower<OwnCopy> | null = null;
  let clock = new JamClock();
  let stopTimers: (() => void) | null = null;
  let nextReaction = 1;
  /** Started here, so the song that plays becomes the first one. */
  let starting = false;
  /** Takes this person's place again after they left or fell out, so a locked Jam still lets them in. */
  let place: { code: string; token: string } | null = null;
  /** The songs that this person just skipped. */
  let asked: { id: number; at: number }[] = [];
  /** Songs on their way into the queue, and what to say when they're in. */
  let adding: { songs: JamSong[]; timer: number; done: string } | null = null;
  let seek: { songId: number; positionMs: number; at: number; timer: number } | null = null;

  const say = (text: string) => useMessageStore.getState().show(text);
  const serverTime = () => Date.now() + clock.offset;

  /** Tells the others where the person went in the song. */
  const sendSeek = () => {
    if (!seek) return;
    const { songId, positionMs, at, timer } = seek;
    window.clearTimeout(timer);
    seek = null;
    const { now } = get();
    // Another song may have come on meanwhile
    if (now?.song.id === songId) {
      const played = now.playing ? Date.now() - at : 0;
      send({ type: "seek", positionMs: Math.min(now.song.durationMs, positionMs + played) });
    }
    follower?.seeks(false);
  };

  const send = (message: ClientMessage): boolean => {
    // In the order it happened
    sendSeek();
    if (connection?.send(message)) return true;
    if (connection) say("You're not connected to the Jam right now. Glint keeps trying.");
    return false;
  };

  const stopAdding = () => {
    window.clearInterval(adding?.timer);
    adding = null;
  };

  const addNext = () => {
    // Each one would replace the one before
    if (get().settings.aux) return stopAdding();
    // After a lost connection it goes on by itself
    if (!adding || get().phase !== "on" || !connection?.send({ type: "add", song: adding.songs[0], positionMs: 0 })) return;
    adding.songs.shift();
    if (adding.songs.length > 0) return;
    say(adding.done);
    stopAdding();
  };

  const cantAdd = () => (roleOf(get()) === "listener" ? "You're a listener in this Jam, so you can't add songs. The host can change that." : "Only the host adds songs to this Jam.");

  const onlyHost = () => say("Only the host can do that. You can vote to skip the song.");

  const controls = {
    togglePlay: () => {
      const s = get();
      if (s.follow.following !== "jam") {
        // Something of their own, which they can play and pause as they like
        if (s.follow.following === "own" || usePlayerStore.getState().isPlaying) return true;
        s.rejoin();
      } else if (hasControls(s) && s.now) send({ type: "playing", on: !s.now.playing });
      else if (s.now?.playing && s.follow.has === "yes") {
        follower?.pause();
        say("You paused only for yourself. Press play to catch up.");
      } else if (s.now && !s.now.playing) say("The Jam is paused. Only the host can go on.");
      else return true;
      return false;
    },
    next: () => {
      const s = get();
      if (!s.now || s.follow.following === "own") return true;
      // Players go on by themselves at the end of a song, and so does the Jam
      if (s.position() > s.now.song.durationMs - 1500) return false;
      if (hasControls(s)) s.skip();
      else {
        if (!s.votes.includes(s.you ?? 0)) say("You voted to skip this song.");
        send({ type: "vote", on: true, id: s.now.song.id });
      }
      return false;
    },
    previous: () => {
      const s = get();
      if (!s.now || s.follow.following === "own") return true;
      if (hasControls(s)) send({ type: "seek", positionMs: 0 });
      else onlyHost();
      return false;
    },
    seek: (positionMs: number) => {
      const s = get();
      if (!s.now || s.follow.following !== "jam" || s.follow.has !== "yes") return true;
      if (hasControls(s)) {
        if (seek) window.clearTimeout(seek.timer);
        seek = {
          songId: s.now.song.id,
          positionMs: Math.max(0, Math.min(s.now.song.durationMs, Math.round(positionMs))),
          at: Date.now(),
          timer: window.setTimeout(sendSeek, SEEK_REST_MS),
        };
        follower?.seeks(true);
        return true;
      }
      onlyHost();
      usePlayerStore.setState({ progressMs: s.position(), progressUpdatedAt: Date.now() });
      return false;
    },
    add: (tracks: LocalTrack[]) => get().add(tracks),
    open: (paths: string[]) => get().openFiles(paths),
  };

  /** What the Jam's own things need while it's on. */
  const settle = () => {
    clock = new JamClock();
    // Before the Jam opens anything of its own
    const upNext = usePlayerStore.getState().localUpNext();
    player = new GlintPlayer(controls);
    follower = new JamFollower<OwnCopy>(player, {
      onChange: (follow) => {
        const before = get().follow;
        set({ follow });
        if (follow.songId !== null && follow.has !== "looking" && (follow.has !== before.has || follow.songId !== before.songId)) {
          connection?.send({ type: "has", id: follow.songId, has: follow.has });
        }
        if (follow.following === "own" && before.following !== "own") say("You're playing something else now. The Jam goes on without you.");
      },
      onToggle: (playing) => {
        const s = get();
        // Only Glint's own player says for sure that it was a person who pressed something
        if (!hasControls(s) || !isGlintCopy(s.follow.source)) return false;
        return connection?.send({ type: "playing", on: playing }) ?? false;
      },
    });
    set({ before: upNext.length > 0 ? upNext : null });

    const measure = () => connection?.send({ type: "clock", sent: Date.now() });
    // On Android, the page only goes on with the screen off when it asks for that
    const phone = getAndroidBridge();
    let awake = false;
    let usedAt = Date.now();
    const stayAwake = () => {
      if (!document.hidden || get().now?.playing) usedAt = Date.now();
      const needed = Date.now() - usedAt < REST_AFTER_MS;
      if (needed !== awake) phone?.setInJam?.((awake = needed));
    };
    const again = () => {
      if (document.hidden && !awake) return;
      connection?.tryNow();
      clock.reset();
      measure();
    };
    const onShown = () => {
      if (document.hidden) return;
      // Android refuses while Glint isn't on the screen, so ask again
      awake = false;
      stayAwake();
      again();
    };
    const step = () => {
      stayAwake();
      follower?.align(serverTime());
      follower?.lookAgain();
    };
    const tick = () => {
      connection?.tick();
      // Its own timer doesn't run while Android has the page asleep
      if (seek && Date.now() - seek.at >= SEEK_REST_MS) sendSeek();
      step();
    };
    stayAwake();
    const stopErrors = usePlayerStore.subscribe(({ actionError }, before) => {
      if (actionError && actionError !== before.actionError) follower?.failed();
    });
    const align = window.setInterval(step, 1000);
    window.addEventListener("glint-jam-tick", tick);
    const measuring = window.setInterval(measure, 5 * 60_000);
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", onShown);
    stopTimers = () => {
      stopErrors();
      phone?.setInJam?.(false);
      window.removeEventListener("glint-jam-tick", tick);
      window.clearInterval(align);
      window.clearInterval(measuring);
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", onShown);
    };
  };

  /** What plays from it stops as well, since the rest of the song wouldn't come anymore. */
  const leaveServer = () => {
    const { guest, disconnectGuest } = useServerStore.getState();
    const { localPlaying, stopLocal } = usePlayerStore.getState();
    if (guest && readServerPath(localPlaying()?.path)?.server === guest.key) stopLocal();
    disconnectGuest();
  };

  /** Back to how things were before the Jam. The song plays on, unless it's from a friend's server. */
  const close = (problem: string | null, lost: string | null = null) => {
    connection = null;
    stopAdding();
    window.clearTimeout(seek?.timer);
    seek = null;
    follower?.stop();
    follower = null;
    player?.release();
    player = null;
    leaveServer();
    stopTimers?.();
    stopTimers = null;
    write("sessionStorage", PLACE_KEY, null);
    set({ ...EMPTY, phase: "off", problem, code: null, codeShown: false, lost, you: null, follow: NOT_FOLLOWING, reactions: [], given: null, duelVote: null, onDiscord: false, chosen: null, shared: null, ...(!lost && { offered: null }) });
  };

  /** Says who came and went, but not when this person joins. */
  const announce = (before: JamState, after: Partial<JamState>) => {
    const { you } = get();
    if (after.members) {
      const known = new Set(before.members.map((m) => m.id));
      const came = after.members.filter((m) => !known.has(m.id) && m.id !== you);
      const left = before.members.filter((m) => m.id !== you && !after.members!.some((a) => a.id === m.id));
      if (came.length > 0) say(`${came.map((m) => m.name).join(" and ")} joined the Jam`);
      else if (left.length > 0) say(`${left.map((m) => m.name).join(" and ")} left the Jam`);
    }
    if (after.host !== undefined && after.host === you && before.host !== null && before.host !== you) say("You're the host of this Jam now");
    else if (before.effects && before.members.length > 0) {
      const now = { ...before, ...after };
      const dj = djOf(now);
      if (dj !== null && dj !== djOf(before)) {
        if (dj === you) say("You're the DJ now. Everyone hears your effects.");
        // In turns it changes with every song
        else if (!inTurn(now)) say(`${now.members.find((m) => m.id === dj)?.name ?? "Someone else"} is the DJ now`);
      }
    }
    const { duel } = after;
    if (duel && duel.phase !== before.duel?.phase && you !== null) {
      const mine = duel.by.includes(you);
      if (duel.phase === "picking" && mine) say("You're in a song duel. Pick your song on the Jam page.");
      if (duel.phase === "voting" && !mine) say("Both songs of the duel are in. Vote on the Jam page.");
    }
  };

  /** After a song that already played before the Jam, the rest of their own Up next would follow. */
  const takeOwnQueue = (now: JamState["now"]) => {
    if (!now || get().follow.following !== "jam" || !player?.heard(now.song)) return;
    const { localUpNext, clearQueue } = usePlayerStore.getState();
    if (localUpNext().length > 1) clearQueue();
  };

  const onMessage = (message: ServerMessage) => {
    const received = Date.now();
    switch (message.type) {
      case "welcome": {
        clock.guess(message.time, received);
        const { code, you, token, state } = message;
        if (!pretended) {
          write("sessionStorage", PLACE_KEY, `${code} ${token}`);
          place = { code, token };
        }
        const again = get().you === you;
        asked = [];
        set({ ...state, code, you });
        if (!again && starting && usePlayerStore.getState().isPlaying) get().addPlaying();
        starting = false;
        // The connection was gone, so the server may not know this yet
        const { follow } = get();
        if (follow.songId === state.now?.song.id && follow.has !== "looking" && follow.songId !== null) {
          send({ type: "has", id: follow.songId, has: follow.has });
        }
        // A few at once, since the quickest answer is the most exact
        for (let i = 0; i < 4; i++) window.setTimeout(() => connection?.send({ type: "clock", sent: Date.now() }), i * 250);
        takeOwnQueue(state.now);
        follower?.update(state.now, serverTime());
        return;
      }
      case "update": {
        const before = get();
        announce(before, message.state);
        set(message.state);
        if (message.state.now === undefined) return;
        takeOwnQueue(message.state.now);
        follower?.update(message.state.now, serverTime());
        return;
      }
      case "clock":
        return clock.add(message.sent, message.time, received);
      case "reaction": {
        const { members, reactions } = get();
        const name = members.find((m) => m.id === message.by)?.name;
        if (!name) return;
        set({ reactions: [...reactions, { id: nextReaction++, by: message.by, name, reaction: message.reaction }].slice(-MAX_REACTIONS) });
        return;
      }
      case "refused":
        if (message.why !== "too-fast") stopAdding();
        return say(REFUSED[message.why]);
    }
  };

  const connect = (code: string, open: () => JamSocket, token?: string) => {
    if (connection) return;
    set({ phase: "joining", problem: null, code, codeShown: false, lost: null });
    if (token) place = { code, token };
    let settled = false;
    connection = new JamConnection({
      open,
      name: get().name || "You",
      token,
      onConnected: (connected) => {
        if (connected && !settled) {
          settled = true;
          settle();
        }
        set({ phase: connected ? "on" : "reconnecting" });
      },
      onMessage,
      onEnd: (why) => {
        const canReturn = CAN_RETURN.includes(why);
        if (!canReturn && place?.code === code) place = null;
        close(JAM_PROBLEMS[why], canReturn && !isMadeUpJam() ? code : null);
        if (settled) useMessageStore.getState().showError(JAM_PROBLEMS[why]);
      },
    });
  };

  const openSocket = (code: string) => () =>
    (OTHER_RELAY ? null : openAndroidSocket(code)) ?? (new WebSocket(`${RELAY.replace(/^http/, "ws")}/api/jam/${code}`) as unknown as JamSocket);

  return {
    ...EMPTY,
    name: cleanName(read("localStorage", NAME_KEY)),
    phase: "off",
    problem: null,
    code: null,
    codeShown: false,
    showCode: (codeShown) => set({ codeShown }),
    lost: null,
    you: null,
    follow: NOT_FOLLOWING,
    reactions: [],
    given: null,
    duelVote: null,
    before: null,
    onDiscord: false,
    chosen: null,
    invited: null,
    shared: null,
    offered: null,

    setName: (typed) => {
      const name = cleanName(typed);
      write("localStorage", NAME_KEY, name || null);
      set({ name });
    },

    start: async () => {
      if (get().phase !== "off" || !get().name) return;
      pretended = false;
      set({ phase: "joining", problem: null, invited: null, offered: null });
      if (isDemoJam()) {
        await useLibraryStore.getState().init();
        const demo = new DemoJam(useLibraryStore.getState().tracks);
        starting = true;
        return connect(demo.code, () => demo.open());
      }
      let problem = JAM_PROBLEMS.start;
      try {
        const res = await fetch(`${RELAY}/api/jam`, { method: "POST", signal: AbortSignal.timeout(10_000) });
        if (res.status === 429) problem = JAM_PROBLEMS.busy;
        const { code } = (await res.json()) as { code?: unknown };
        // They may have pressed Cancel meanwhile
        if (get().phase !== "joining") return;
        if (typeof code === "string" && isCode(code)) {
          starting = true;
          return connect(code, openSocket(code));
        }
      } catch (err) {
        // No answer at all, or a page instead of one
        if (!(err instanceof SyntaxError)) problem = JAM_PROBLEMS.offline;
      }
      if (get().phase === "joining") set({ phase: "off", problem });
    },

    join: (typed) => {
      if (get().phase !== "off" || !get().name) return;
      const code = readCode(typed);
      if (!code) return set({ problem: JAM_PROBLEMS.code });
      // The code alone is enough when the account came with it before
      const { invited, lost, offered } = get();
      set({ invited: null, offered: accountInLink(typed) ?? (code === invited || code === lost ? offered : null) });
      starting = pretended = false;
      if (isDemoJam()) return void get().start();
      connect(code, openSocket(code), place?.code === code ? place.token : undefined);
    },

    resume: () => {
      const [code, token] = read("sessionStorage", PLACE_KEY).split(" ");
      if (isDemoJam() || get().phase !== "off" || !get().name || !code || !token || !isCode(code)) return;
      pretended = false;
      void useServerStore.getState().findGuest();
      connect(code, openSocket(code), token);
    },

    pretend: (code, open, starts) => {
      if (get().phase !== "off") throw new Error("Leave the Jam that's on first.");
      pretended = true;
      starting = starts;
      connect(code, open);
    },

    leave: () => {
      connection?.leave();
      close(null);
    },
    dismissProblem: () => set({ problem: null }),
    invite: (invited, offered = null) => {
      const s = get();
      // For someone who's here already, a new link can only bring the account
      if (!isJamOn(s)) set({ invited, offered });
      else if (invited === s.code && !useServerStore.getState().guest) set({ offered });
    },
    share: (shared) => set({ shared }),
    takeOffer: async () => {
      const { offered, code } = get();
      if (!offered) return;
      await useServerStore.getState().connectGuest(offered);
      const s = get();
      // They may have left or said no meanwhile
      if (s.code !== code || s.offered !== offered || !isJamOn(s)) return leaveServer();
      // The song that plays may be there
      if (s.follow.following === "jam" && s.follow.has !== "yes") s.rejoin();
    },
    refuseOffer: () => {
      set({ offered: null });
      if (useServerStore.getState().guest) leaveServer();
    },
    send,

    add: (tracks) => {
      if (!canAdd(get())) return say(cantAdd());
      // The server says nothing about songs that it doesn't take
      const all = tracks.map(toShared).filter(readSong);
      const { queue, you, settings } = get();
      const songs = all.slice(0, settings.aux ? 1 : Math.max(1, roomFor(queue, you, adding?.songs.length)));
      if (songs.length === 0) {
        return say(tracks.some((t) => t.durationMs > 0) ? "Songs in a Jam can be from 5 seconds to 6 hours long." : "This song has no length, so it can't be shared.");
      }
      const more = adding ? songs : songs.splice(ADD_AT_ONCE);
      const total = adding ? 0 : songs.length + more.length;
      if (!adding && !songs.every((song) => send({ type: "add", song, positionMs: 0 }))) return;
      if (settings.aux) return say(`“${songs[0].title}” is your song for the aux`);
      const count = total || more.length;
      const what = count === 1 ? `“${(songs[0] ?? more[0]).title}”` : `${count} songs`;
      const done = all.length > count ? `Added the first ${what} to the Jam. There's no room for more right now.` : `Added ${what} to the Jam`;
      if (adding) Object.assign(adding, { songs: [...adding.songs, ...more], done });
      else if (more.length > 0) adding = { songs: more, done, timer: window.setInterval(addNext, ADD_EVERY_MS) };
      else say(done);
    },

    openFiles: async (paths) => {
      if (!canAdd(get())) {
        say(cantAdd());
        return null;
      }
      try {
        const files = inFileOrder(await invoke<LocalTrack[]>("load_local_media", { paths }));
        if (files.length === 0) return "No supported audio files found.";
        if (!player) return null;
        player.remember(files);
        if (files.length > (get().settings.aux ? 1 : FEW_FILES)) set({ chosen: files });
        else get().add(files);
        return null;
      } catch (err) {
        return String(err);
      }
    },
    choose: (chosen) => set({ chosen }),

    addPlaying: () => {
      const { track } = usePlayerStore.getState();
      if (!track?.durationMs) return;
      const positionMs = Math.max(0, Math.min(track.durationMs, Math.round(player?.look().positionMs ?? 0)));
      send({ type: "add", song: toShared(track), positionMs });
    },

    skip: () => {
      const { now, queue } = get();
      if (!now) return;
      const t = Date.now();
      asked = asked.filter((a) => t - a.at < SKIP_ANSWER_MS);
      // Pressed twice before the server answered, so they mean the song after it
      const song = [now.song, ...queue].find(({ id }) => !asked.some((a) => a.id === id));
      if (song && send({ type: "skip", id: song.id })) asked.push({ id: song.id, at: t });
    },
    vote: () => send({ type: "vote", on: !get().votes.includes(get().you ?? 0), id: get().now?.song.id }),
    react: (reaction) => send({ type: "react", reaction }),
    score: (stars) => {
      const song = get().now?.song.id;
      if (song !== undefined && send({ type: "score", id: song, stars })) set({ given: { song, stars } });
    },
    voteDuel: (side) => {
      const until = get().duel?.until;
      if (until !== undefined && send({ type: "duelVote", side })) set({ duelVote: { until, side } });
    },
    dropReaction: (id) => set((s) => ({ reactions: s.reactions.filter((r) => r.id !== id) })),
    rejoin: () => follower?.rejoin(serverTime()),
    rests: (on) => follower?.rests(on),

    playBefore: () => {
      const { before } = get();
      set({ before: null });
      if (before) void usePlayerStore.getState().playLocalTracks(before);
    },
    setOnDiscord: (onDiscord) => set({ onDiscord }),
    position: () => {
      const { now } = get();
      return now ? positionAt(now, serverTime()) : 0;
    },
    timeLeft: (until) => Math.max(0, until - serverTime()),
  };
});

export const SOURCE_NAMES: Record<CopySource, string> = {
  library: "your library",
  server: "your music server",
  guest: "your friend's music server",
  spotify: "Spotify",
  other: "another app",
};

/** The link for the Discord button, or null when it shouldn't be there. A locked Jam would only turn people away. */
export const discordJamUrl = (s: Pick<JamStore, "onDiscord" | "code" | "phase" | "settings">) =>
  s.onDiscord && s.code && isJamOn(s) && !s.settings.locked ? jamLink(s.code) : null;
