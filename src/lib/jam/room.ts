/** One Jam: who's in it, what plays and what comes next. It knows nothing about connections, so tests and the demo can use it too. */
import { type EffectsChange, type JamEffects, movesSong } from "./jamEffects";
import { PICK_MS, RESULT_MS, samePick, type SavedDuel, showDuel, VOTE_MS, winnersOf } from "./duel";
import {
  type ClientMessage,
  type CloseReason,
  DEFAULT_SETTINGS,
  djOf,
  type HasSong,
  JAM_VERSION,
  type JamAux,
  type JamEntry,
  type JamPlaying,
  type JamRole,
  type JamSettings,
  type JamState,
  MAX_MEMBERS,
  MAX_NAME,
  MAX_QUEUE,
  MAX_QUEUE_EACH,
  positionAt,
  type Refusal,
  type ServerMessage,
} from "./protocol";

/** Someone whose connection is lost keeps their place this long. */
export const KEEP_PLACE_MS = 2 * 60_000;
/** A host who is gone this long hands over to the next person. */
export const HOST_AWAY_MS = 20_000;
/** An empty Jam ends after this. */
export const EMPTY_MS = 10 * 60_000;
/** No Jam lasts longer, in case someone forgets to leave. */
export const MAX_AGE_MS = 24 * 60 * 60_000;
/** This many people who left are remembered, so a locked Jam lets them in again. */
const MAX_KNOWN = 50;
/** A moment to open the next song, so nobody misses its start. */
const GAP_MS = 700;

interface Member {
  id: number;
  name: string;
  /** Lets this person, and nobody else, take their place again. */
  token: string;
  goneAt: number | null;
  has: HasSong;
  duels?: boolean;
  role?: JamRole;
}

/** What's kept while the server sleeps. */
export interface SavedRoom {
  code: string;
  createdAt: number;
  nextId: number;
  members: Member[];
  host: number | null;
  /** In the order it was added or moved to. */
  queue: JamEntry[];
  now: JamPlaying | null;
  votes: number[];
  settings: JamSettings;
  /** Whose song played last, for taking turns. */
  lastBy: number | null;
  emptySince: number | null;
  /** People who were in the Jam and weren't removed. Jams that began before this existed don't have it, or only the tokens. */
  known?: (string | { token: string; id: number })[];
  /** Only while the aux is passed around. */
  aux?: SavedAux | null;
  duel?: SavedDuel | null;
  /** Jams that began before this existed don't have it. */
  effects?: EffectsChange;
  held?: JamEffects["held"];
}

interface SavedAux {
  /** For the song that plays. */
  given: { member: number; stars: number }[];
  /** `sum` is of each song's average, so a song that many scored doesn't count more. */
  board: { id: number; name: string; songs: number; sum: number }[];
  last: JamAux["last"];
}

/** One digit after the point is enough. */
const round = (stars: number) => Math.round(stars * 10) / 10;

function showAux({ given, board, last }: SavedAux): JamAux {
  return {
    scored: given.map((g) => g.member),
    board: board.map(({ id, name, songs, sum }) => ({ id, name, songs, stars: round(sum / songs) })).sort((a, b) => b.stars - a.stars || b.songs - a.songs),
    last,
  };
}

export type Out =
  /** Without `to`, it's for everyone. */
  | { to?: number; message: ServerMessage }
  | { close: number; why: CloseReason };

const tokenOf = (known: string | { token: string }) => (typeof known === "string" ? known : known.token);

const newToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

/**
 * One song from each person in turn, starting after the one whose song played last. Songs of people who left come at the end.
 * `members` go up, so the place of someone who left is known too.
 */
export function takeTurns(queue: JamEntry[], members: number[], lastBy: number | null): JamEntry[] {
  const start = lastBy === null ? 0 : Math.max(0, members.findIndex((id) => id > lastBy));
  const order = [...members.slice(start), ...members.slice(0, start)];
  const waiting = order.map((id) => queue.filter((song) => song.by === id));
  const turns: JamEntry[] = [];
  for (let round = 0; waiting.some((songs) => songs.length > round); round++) {
    for (const songs of waiting) if (songs[round]) turns.push(songs[round]);
  }
  return [...turns, ...queue.filter((song) => !members.includes(song.by))];
}

export const votesNeeded = (people: number) => Math.floor(people / 2) + 1;

export class JamRoom {
  ended = false;
  /** Something changed that has to survive a restart. */
  changed = true;
  private out: Out[] = [];
  private dirty = new Set<keyof JamState>();

  private constructor(private readonly s: SavedRoom) {}

  static create(code: string, now: number): JamRoom {
    return new JamRoom({
      code, createdAt: now, nextId: 1, members: [], host: null, queue: [], now: null, votes: [],
      settings: { ...DEFAULT_SETTINGS }, lastBy: null, emptySince: now,
    });
  }

  static restore(saved: SavedRoom): JamRoom {
    const room = new JamRoom(saved);
    room.changed = false;
    return room;
  }

  save(): SavedRoom {
    this.changed = false;
    return this.s;
  }

  /** What to send since the last call, with everything that changed in one update. */
  take(now: number): Out[] {
    const out = this.out;
    this.out = [];
    if (this.dirty.size > 0 && !this.ended) {
      const all = this.state();
      const state = Object.fromEntries([...this.dirty].map((part) => [part, all[part]])) as Partial<JamState>;
      out.unshift({ message: { type: "update", time: now, state } });
    }
    this.dirty.clear();
    return out;
  }

  state(): JamState {
    const { members, host, now, votes, settings } = this.s;
    return {
      members: members.map(({ id, name, goneAt, has, duels, role }) => ({ id, name, here: goneAt === null, has, duels: Boolean(duels), ...(role && { role }) })),
      host,
      queue: this.upcoming(),
      now,
      votes,
      votesNeeded: votesNeeded(this.here().length),
      // A Jam may have begun before the newest settings existed
      settings: { ...DEFAULT_SETTINGS, ...settings },
      aux: this.s.aux ? showAux(this.s.aux) : null,
      duel: this.s.duel ? showDuel(this.s.duel) : null,
      effects: { on: this.s.effects ?? {}, held: this.s.held ?? null },
    };
  }

  /** Answers with the member's ID, or why they can't join. */
  join(message: Extract<ClientMessage, { type: "join" }>, now: number): number | CloseReason {
    this.tick(now);
    if (this.ended) return "ended";
    if (message.version !== JAM_VERSION) return "outdated";
    const { s } = this;
    let member = message.token ? s.members.find((m) => m.token === message.token) : undefined;
    if (!member) {
      const known = message.token === undefined ? undefined : s.known?.find((k) => tokenOf(k) === message.token);
      if (s.settings.locked && !known) return "locked";
      if (s.members.length >= MAX_MEMBERS) return "full";
      // With the ID they had, so their songs and stars are still theirs
      const id = typeof known === "object" ? known.id : s.nextId++;
      member = { id, name: this.freeName(message.name), token: known ? tokenOf(known) : newToken(), goneAt: null, has: "looking" };
      // In the order of the IDs, which is also the order of turns
      s.members = [...s.members, member].sort((a, b) => a.id - b.id);
      if (known) s.known = s.known?.filter((k) => k !== known);
    }
    member.goneAt = null;
    member.duels = message.duels;
    s.emptySince = null;
    s.host ??= member.id;
    this.touch("members", "host", "votesNeeded", ...(this.inTurn() ? ["queue" as const] : []));
    const { id, token } = member;
    // Only for them. The others get an update.
    this.out.push({ to: id, message: { type: "welcome", code: s.code, you: id, token, time: now, state: this.state() } });
    return id;
  }

  /** The connection is lost, and may come back. */
  gone(id: number, now: number) {
    const member = this.member(id);
    if (!member || member.goneAt !== null) return;
    member.goneAt = now;
    this.touch("members");
    this.letGo(id);
    this.afterLeaving(now);
  }

  handle(id: number, message: ClientMessage, now: number) {
    this.tick(now);
    const member = this.member(id);
    if (!member || this.ended) return;
    const { s } = this;
    const isHost = s.host === id;
    const helps = isHost || member.role === "cohost";
    const controls = helps || s.settings.everyoneControls;
    const isDj = djOf(this.state()) === id;
    const refuse = (why: Refusal) => void this.out.push({ to: id, message: { type: "refused", why } });

    switch (message.type) {
      case "join":
        return;
      case "leave":
        return this.remove(id, now);
      case "clock":
        return void this.out.push({ to: id, message: { type: "clock", sent: message.sent, time: now } });
      case "react":
        return void this.out.push({ message: { type: "reaction", by: id, reaction: message.reaction } });
      case "add": {
        if (!helps && (s.settings.hostAdds || member.role === "listener")) return refuse("not-allowed");
        const pick = s.settings.aux ? s.queue.findIndex((song) => song.by === id && !song.duel) : -1;
        if (pick >= 0) {
          // One song each, so this is a change of mind
          s.queue = s.queue.map((song, i) => (i === pick ? { ...message.song, id: s.nextId++, by: id, byName: member.name } : song));
          return this.touch("queue");
        }
        if (s.queue.length >= MAX_QUEUE) return refuse("queue-full");
        if (s.queue.filter((song) => song.by === id).length >= MAX_QUEUE_EACH) return refuse("too-many-songs");
        s.queue.push({ ...message.song, id: s.nextId++, by: id, byName: member.name });
        this.touch("queue");
        if (!s.now) this.next(now, Math.min(message.positionMs, message.song.durationMs));
        return;
      }
      case "remove": {
        const song = s.queue.find((q) => q.id === message.id);
        if (!song) return;
        if (!helps && song.by !== id) return refuse("not-allowed");
        s.queue = s.queue.filter((q) => q !== song);
        return this.touch("queue");
      }
      case "move": {
        // Whose turn it is decides the order then
        if (!helps || this.inTurn()) return refuse("not-allowed");
        const song = s.queue.find((q) => q.id === message.id);
        if (!song) return;
        const rest = s.queue.filter((q) => q !== song);
        rest.splice(message.to, 0, song);
        s.queue = rest;
        return this.touch("queue");
      }
      case "playNow": {
        if (!controls) return refuse("not-allowed");
        const song = s.queue.find((q) => q.id === message.id);
        if (song) this.start(song, now, 0);
        return;
      }
      case "playing":
        if (!controls) return refuse("not-allowed");
        if (!s.now || s.now.playing === message.on) return;
        s.now = { ...s.now, playing: message.on, positionMs: positionAt(s.now, now), at: now };
        return this.touch("now");
      case "seek":
        if (!controls) return refuse("not-allowed");
        if (!s.now) return;
        s.now = { ...s.now, positionMs: Math.min(message.positionMs, s.now.song.durationMs), at: now };
        return this.touch("now");
      case "skip":
        if (!controls) return refuse("not-allowed");
        // That song was just skipped by someone else, or is over
        if (message.id !== undefined && s.now?.song.id !== message.id) return;
        return this.next(now);
      case "vote":
        if (!s.now || (message.id !== undefined && s.now.song.id !== message.id)) return;
        s.votes = [...s.votes.filter((v) => v !== id), ...(message.on ? [id] : [])];
        this.touch("votes");
        return this.countVotes(now);
      case "has":
        // An answer about the last song can come late
        if (s.now?.song.id !== message.id || member.has === message.has) return;
        member.has = message.has;
        return this.touch("members");
      case "score": {
        // A score for the last song can come late, and nobody scores their own
        if (!s.aux || s.now?.song.id !== message.id || s.now.song.by === id) return;
        s.aux.given = [...s.aux.given.filter((g) => g.member !== id), { member: id, stars: message.stars }];
        return this.touch("aux");
      }
      case "duel": {
        if (!controls) return refuse("not-allowed");
        const two = message.by.map((who) => this.member(who));
        if (two[0] === two[1] || !two.every((m) => m?.duels && m.goneAt === null) || (s.duel && s.duel.phase !== "over")) return;
        s.duel = { theme: message.theme, by: message.by, picks: [null, null], votes: [], phase: "picking", until: now + PICK_MS };
        return this.touch("duel");
      }
      case "duelPick": {
        const side = s.duel?.by.indexOf(id) ?? -1;
        if (side < 0 || s.duel?.phase !== "picking") return;
        s.duel.picks[side] = message.song;
        if (s.duel.picks.every(Boolean)) Object.assign(s.duel, { phase: "voting", until: now + VOTE_MS });
        this.touch("duel");
        return samePick(s.duel.picks) ? this.endDuel(s.duel, now) : this.countDuel(now);
      }
      case "duelVote": {
        const { duel } = s;
        if (duel?.phase !== "voting" || duel.by.includes(id)) return;
        duel.votes = [...duel.votes.filter((v) => v.member !== id), { member: id, side: message.side }];
        this.touch("duel");
        return this.countDuel(now);
      }
      case "duelEnd":
        if (!controls && !s.duel?.by.includes(id)) return refuse("not-allowed");
        if (!s.duel || s.duel.phase === "over") return;
        s.duel = null;
        return this.touch("duel");
      case "settings": {
        // Who has the effects may also share them
        if (!isHost && !(isDj && Object.keys(message.change).every((key) => key === "everyoneEffects"))) return refuse("not-allowed");
        s.settings = { ...s.settings, ...message.change };
        // With only the host's songs, there are no turns to take
        if (message.change.aux) Object.assign(s.settings, { hostAdds: false, turns: false });
        else if (message.change.turns) Object.assign(s.settings, { hostAdds: false, aux: false });
        else if (message.change.hostAdds) Object.assign(s.settings, { turns: false, aux: false });
        if (Boolean(s.aux) !== Boolean(s.settings.aux)) {
          s.aux = s.settings.aux ? { given: [], board: [], last: null } : null;
          this.touch("aux");
        }
        return this.touch("settings", "queue");
      }
      case "host":
        if (!isHost) return refuse("not-allowed");
        if (this.member(message.member)?.goneAt !== null) return;
        s.host = message.member;
        this.setRole(message.member, this.member(message.member)?.role === "dj" ? "dj" : null);
        return this.touch("host");
      case "role":
        // The host can do all of it anyway, and only hands the effects to someone
        if (!isHost || (message.member === id && message.role !== "dj" && message.role !== null)) return refuse("not-allowed");
        return this.setRole(message.member, message.role);
      case "effects": {
        if (!isDj && !s.settings.everyoneEffects) return refuse("not-allowed");
        s.effects = { ...s.effects, ...message.change };
        this.touch("effects");
        const rate = s.effects.tempo ?? 1;
        if (!s.now || (s.now.rate ?? 1) === rate) return;
        s.now = { ...s.now, rate, positionMs: positionAt(s.now, now), at: now };
        return this.touch("now");
      }
      case "hold": {
        if (message.effect) {
          if (!isDj && !s.settings.everyoneEffects) return refuse("not-allowed");
          s.held = { by: id, effect: message.effect };
          return this.touch("effects");
        }
        // Someone else may have taken over
        if (s.held?.by !== id) return;
        const moved = movesSong(s.held.effect);
        this.letGo(id);
        if (!moved || message.positionMs === undefined || !s.now) return;
        // Both only ever fall behind
        s.now = { ...s.now, positionMs: Math.min(message.positionMs, positionAt(s.now, now)), at: now };
        return this.touch("now");
      }
      case "kick":
        if (!isHost || message.member === id) return refuse("not-allowed");
        if (!this.member(message.member)) return;
        this.out.push({ close: message.member, why: "removed" });
        s.queue = s.queue.filter((song) => song.by !== message.member);
        this.touch("queue");
        return this.remove(message.member, now, false);
      case "end":
        return isHost ? this.end() : refuse("not-allowed");
    }
  }

  /** Does what's due: the next song, people who don't come back, a new host, or the end. */
  tick(now: number) {
    if (this.ended) return;
    const { s } = this;
    if (now >= s.createdAt + MAX_AGE_MS) return this.end();
    for (const m of s.members.filter((m) => m.goneAt !== null && now >= m.goneAt + KEEP_PLACE_MS)) this.remove(m.id, now);
    this.passHost(now);
    if (s.emptySince !== null && now >= s.emptySince + EMPTY_MS) return this.end();
    // While the server slept, several songs may have ended, and a duel too
    for (;;) {
      const [song, duel] = [this.songEnd() ?? Infinity, s.duel?.until ?? Infinity];
      if (Math.min(song, duel) > now) return;
      if (duel <= song) this.duelDue(duel);
      else this.next(song);
    }
  }

  /** When `tick` has something to do next. */
  wakeAt(): number {
    const { s } = this;
    const times = [s.createdAt + MAX_AGE_MS];
    if (s.emptySince !== null) times.push(s.emptySince + EMPTY_MS);
    else times.push(this.songEnd() ?? Infinity);
    if (s.duel) times.push(s.duel.until);
    for (const { id, goneAt } of s.members) {
      if (goneAt === null) continue;
      times.push(goneAt + KEEP_PLACE_MS);
      if (id === s.host && this.here().length > 0) times.push(goneAt + HOST_AWAY_MS);
    }
    return Math.min(...times);
  }

  private member(id: number) {
    return this.s.members.find((m) => m.id === id);
  }

  private here() {
    return this.s.members.filter((m) => m.goneAt === null);
  }

  private inTurn() {
    return this.s.settings.turns || Boolean(this.s.settings.aux);
  }

  private upcoming(): JamEntry[] {
    const { queue, members } = this.s;
    if (!this.inTurn()) return queue;
    // Songs that won a duel aren't part of the turns
    return [...queue.filter((q) => q.duel), ...takeTurns(queue.filter((q) => !q.duel), members.map((m) => m.id), this.lastTurn())];
  }

  private lastTurn() {
    const { now, lastBy } = this.s;
    return now && !now.song.duel ? now.song.by : lastBy;
  }

  /** Over as soon as everyone who can vote has. */
  private countDuel(now: number) {
    const { duel } = this.s;
    if (duel?.phase !== "voting") return;
    const waiting = this.here().some((m) => m.duels && !duel.by.includes(m.id) && !duel.votes.some((v) => v.member === m.id));
    if (!waiting) this.endDuel(duel, now);
  }

  private duelDue(now: number) {
    const { duel } = this.s;
    // Someone who was alone in picking wins
    if (duel && duel.phase !== "over" && duel.picks.some(Boolean)) return this.endDuel(duel, now);
    this.s.duel = null;
    this.touch("duel");
  }

  private endDuel(duel: SavedDuel, now: number) {
    const { s } = this;
    const songs = (samePick(duel.picks) ? [0 as const] : winnersOf(duel)).map((side): JamEntry => {
      const by = duel.by[side];
      return { ...duel.picks[side]!, id: s.nextId++, by, byName: this.member(by)?.name ?? "", duel: true };
    });
    s.queue = [...songs, ...s.queue];
    Object.assign(duel, { phase: "over", until: now + RESULT_MS });
    this.touch("duel", "queue");
    if (!s.now) this.next(now);
  }

  private touch(...parts: (keyof JamState)[]) {
    this.changed = true;
    for (const part of parts) this.dirty.add(part);
  }

  /** There's one DJ at a time. */
  private setRole(id: number, role: JamRole | null) {
    for (const m of this.s.members) {
      if (m.id === id) m.role = role ?? undefined;
      else if (role === "dj" && m.role === "dj") m.role = undefined;
    }
    this.touch("members");
  }

  /** An effect doesn't stay held by someone who's gone. */
  private letGo(id: number) {
    if (this.s.held?.by !== id) return;
    this.s.held = null;
    this.touch("effects");
  }

  /** Two people can't have the same name, or one could pass for the other. */
  private freeName(name: string): string {
    const taken = new Set(this.s.members.map((m) => m.name.toLowerCase()));
    for (let i = 1; ; i++) {
      const suffix = i === 1 ? "" : ` (${i})`;
      const free = [...name].slice(0, MAX_NAME - suffix.length).join("").trim() + suffix;
      if (!taken.has(free.toLowerCase())) return free;
    }
  }

  private songEnd(): number | null {
    const { now } = this.s;
    return now?.playing ? now.at + (now.song.durationMs - now.positionMs) / (now.rate ?? 1) : null;
  }

  private next(now: number, positionMs = 0) {
    const [song] = this.upcoming();
    if (song) return this.start(song, now, positionMs);
    this.countScores();
    this.s.lastBy = this.lastTurn();
    this.s.now = null;
    this.newSong();
  }

  private start(song: JamEntry, now: number, positionMs: number) {
    const { s } = this;
    this.countScores();
    s.queue = s.queue.filter((q) => q !== song);
    // Someone who starts a Jam with the song they're playing shouldn't hear a gap
    const rate = s.effects?.tempo ?? 1;
    s.now = { song, playing: true, positionMs, at: positionMs > 0 ? now : now + GAP_MS, ...(rate !== 1 && { rate }) };
    if (!song.duel) s.lastBy = song.by;
    this.newSong();
  }

  private newSong() {
    this.s.votes = [];
    for (const m of this.s.members) m.has = "looking";
    this.touch("now", "queue", "votes", "members");
  }

  /** The song is over, so everyone hears what it got. */
  private countScores() {
    const { aux, now } = this.s;
    if (!aux || !now) return;
    const { by, byName, title } = now.song;
    if (aux.given.length > 0) {
      const stars = aux.given.reduce((sum, g) => sum + g.stars, 0) / aux.given.length;
      const before = aux.board.find((b) => b.id === by) ?? { id: by, name: byName, songs: 0, sum: 0 };
      aux.board = [...aux.board.filter((b) => b.id !== by), { ...before, songs: before.songs + 1, sum: before.sum + stars }];
      aux.last = { title, byName, stars: round(stars) };
    } else aux.last = null;
    aux.given = [];
    this.touch("aux");
  }

  private countVotes(now: number) {
    const { s } = this;
    const here = this.here().map((m) => m.id);
    const votes = s.votes.filter((id) => here.includes(id)).length;
    if (s.now && votes > 0 && votes >= votesNeeded(here.length)) this.next(now);
  }

  private remove(id: number, now: number, mayReturn = true) {
    const { s } = this;
    const token = this.member(id)?.token;
    if (token && mayReturn) s.known = [...(s.known ?? []), { token, id }].slice(-MAX_KNOWN);
    this.letGo(id);
    s.members = s.members.filter((m) => m.id !== id);
    s.votes = s.votes.filter((v) => v !== id);
    if (s.host === id) s.host = this.here()[0]?.id ?? null;
    if (s.duel && s.duel.phase !== "over" && s.duel.by.includes(id)) {
      s.duel = null;
      this.touch("duel");
    }
    this.touch("members", "host", "votes", "queue");
    this.afterLeaving(now);
  }

  private afterLeaving(now: number) {
    this.touch("votesNeeded");
    if (this.here().length === 0) this.s.emptySince ??= now;
    else {
      this.countVotes(now);
      this.countDuel(now);
    }
  }

  private passHost(now: number) {
    const { s } = this;
    const host = s.host === null ? undefined : this.member(s.host);
    const next = this.here()[0];
    if (!next || (host && (host.goneAt === null || now < host.goneAt + HOST_AWAY_MS))) return;
    s.host = next.id;
    this.touch("host");
  }

  private end() {
    this.ended = true;
    this.changed = true;
    for (const m of this.here()) this.out.push({ close: m.id, why: "ended" });
  }
}
