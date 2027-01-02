import { type Curve, bendRest, curveAt } from "@/lib/foryou/evening";
import { seeded } from "@/lib/foryou/random";
import { keyToCamelot, splitGenres } from "@/lib/history/statsRange";
import { filedArtist, normalizeText } from "@/lib/local/libraryIndex";
import type { LocalTrack } from "@/lib/local/types";

export const ARCS = [
  { id: "steady", label: "Steady", desc: "Keeps the same mood" },
  { id: "build", label: "Build up", desc: "Starts calm, ends big" },
  { id: "wind", label: "Wind down", desc: "Starts big, ends calm" },
  { id: "wave", label: "Wave", desc: "Rises and falls" },
] as const;
export type Arc = (typeof ARCS)[number]["id"];

/** Null goes on for as long as someone listens. */
export type DjMinutes = 30 | 60 | 120 | null;

/** A library song with everything the planner compares. */
export interface DjSong {
  track: LocalTrack;
  artist: string;
  /** Title and artist, so the same song on two albums plays once. */
  name: string;
  genres: string[];
  bpm: number | null;
  /** Place on the Camelot wheel: 0 to 11 for minor keys, 12 to 23 for major ones. */
  key: number | null;
  /** How lively it is next to the other songs in the library, from 0 to 1. Songs without a clue are in the middle. */
  energy: number;
  /** The energy is guessed from the tempo or genre, and not just put in the middle. */
  energyKnown: boolean;
  favorite: boolean;
  plays: number;
  /** When it was last played, in milliseconds since 1970. 0 for never. */
  last: number;
}

const MIN_BPM = 30;
const MAX_BPM = 300;
/** Lengths that streams and damaged files don't tell. */
const USUAL_MS = 210_000;
const DAY_MS = 86_400_000;

/** Reads "C#m", "Db", "A minor", "8A" and "08A". */
export function wheelPlace(key: string | undefined): number | null {
  const found = keyToCamelot(key?.trim().replace(/^0(?=\d)/, ""));
  if (!found) return null;
  return parseInt(found.camelot, 10) - 1 + (found.mode === "major" ? 12 : 0);
}

export const wheelName = (place: number) => `${(place % 12) + 1}${place < 12 ? "A" : "B"}`;

/** How badly two keys fit, from 0 to 1. Neighbors on the wheel sound good together. */
export function keyClash(a: number | null, b: number | null): number {
  // Not knowing is better than a clash, and worse than a fit
  if (a === null || b === null) return 0.5;
  const steps = Math.abs((a % 12) - (b % 12));
  const around = Math.min(steps, 12 - steps);
  const sameMode = a < 12 === b < 12;
  if (around === 0) return sameMode ? 0 : 0.1;
  if (around === 1) return sameMode ? 0.1 : 0.45;
  return around === 2 && sameMode ? 0.6 : 1;
}

/** How badly two tempos fit, from 0 to 1. 70 and 140 have the same pulse, so those count as close. */
export function tempoClash(a: number | null, b: number | null): number {
  if (a === null || b === null) return 0.5;
  const apart = Math.log2(a / b);
  // An eighth of an octave is about 9 percent, which is as far as DJs like to go
  const far = (octaves: number) => Math.min(1, Math.abs(octaves) * 8);
  return Math.min(far(apart), Math.min(far(apart - 1), far(apart + 1)) + 0.15, 1);
}

/** First match wins, so the more exact names come first. */
const GENRE_ENERGY: [RegExp, number][] = [
  [/ambient|drone|sleep|meditat|new age/, 0.08],
  [/drum ?(and|&|n|'n') ?bass|dnb|jungle|hardcore|hardstyle|gabber/, 0.95],
  [/metal|grindcore|thrash/, 0.93],
  [/punk|ska/, 0.86],
  [/techno|trance|edm|big room|dubstep/, 0.86],
  [/lo-?fi|chill|downtempo|trip.?hop|slowcore/, 0.24],
  [/classical|baroque|piano|orchestra|chamber|opera|choral/, 0.16],
  [/bossa|lounge|easy listening/, 0.28],
  [/folk|acoustic|singer|americana|bluegrass/, 0.3],
  [/house|disco|dance|eurodance|garage/, 0.76],
  [/synth|new wave|electro/, 0.64],
  [/hip.?hop|rap|trap|grime|drill/, 0.62],
  [/funk|afro|latin|reggaeton|salsa|samba|k-?pop|j-?pop/, 0.68],
  [/reggae|dub|r ?& ?b|rnb|soul|gospel|blues/, 0.42],
  [/jazz|swing/, 0.38],
  [/soundtrack|score/, 0.34],
  [/hard rock|grunge/, 0.8],
  [/rock/, 0.68],
  [/indie|alternative|country/, 0.52],
  [/pop/, 0.6],
];

const genreEnergy = (genre: string) => GENRE_ENERGY.find(([pattern]) => pattern.test(genre))?.[1] ?? null;

/** Guesses how lively a song is. Null without a tempo or a genre it knows. */
export function guessEnergy(bpm: number | null, genres: string[]): number | null {
  const known = genres.map(genreEnergy).filter((e) => e !== null);
  const fromGenre = known.length > 0 ? known.reduce((a, b) => a + b, 0) / known.length : null;
  const fromBpm = bpm === null ? null : Math.min(1, Math.max(0, (bpm - 60) / 110));
  if (fromGenre === null || fromBpm === null) return fromGenre ?? fromBpm;
  // Calm music is often written at double its tempo, so the genre has the last word
  return fromGenre * 0.55 + fromBpm * 0.45;
}

export interface DjFacts {
  bpm?: number;
  key?: string;
  favorite: boolean;
  plays: number;
  last: number;
}

/** One song without its place among the others. `rankEnergy` fills that in. */
export function djSong(track: LocalTrack, facts: DjFacts): DjSong {
  const genres = splitGenres(track.genre).map(normalizeText);
  const bpm = facts.bpm && facts.bpm >= MIN_BPM && facts.bpm <= MAX_BPM ? facts.bpm : null;
  const energy = guessEnergy(bpm, genres);
  const artist = normalizeText(filedArtist(track));
  return {
    track, artist, genres, bpm,
    name: `${normalizeText(track.title)}|${artist}`,
    key: wheelPlace(facts.key),
    energy: energy ?? 0.5,
    energyKnown: energy !== null,
    favorite: facts.favorite,
    plays: facts.plays,
    last: facts.last,
  };
}

/** Turns energies into places between the calmest and the liveliest song, so a mood works in any library. */
export function rankEnergy(songs: DjSong[]): DjSong[] {
  const known = songs.filter((s) => s.energyKnown).sort((a, b) => a.energy - b.energy);
  for (let from = 0; from < known.length; ) {
    let to = from + 1;
    while (to < known.length && known[to].energy === known[from].energy) to++;
    const place = known.length === 1 ? 0.5 : (from + to - 1) / 2 / (known.length - 1);
    for (let i = from; i < to; i++) known[i] = { ...known[i], energy: place };
    from = to;
  }
  const byPath = new Map(known.map((s) => [s.track.path, s]));
  return songs.map((s) => byPath.get(s.track.path) ?? s);
}

export interface DjRequest {
  arc: Arc;
  minutes: number | null;
  /** A drawn line instead of the arc. */
  curve?: Curve;
  /** The minute where planning begins, when the songs before don't tell. */
  at?: number;
  /** The first song. */
  first?: DjSong;
  /** Songs by this artist come up again and again. */
  artist?: string;
  /** Songs that share one of these come first. */
  genres?: string[];
  /** The genre was asked for, and isn't just the one of the first song. */
  genreWanted?: boolean;
  /** How much livelier than the curve it has become, from -1 to 1. */
  lift?: number;
  seed: number;
  now: number;
}

export type Steer = "calmer" | "livelier" | "same";
/** One press is a fifth of the library further. */
const STEER_STEP = 0.2;
const inRange = (energy: number) => Math.min(1, Math.max(0, energy));

/** The request from here on, when someone wants another mood than the one they hear. `minute` is how far the mix is. */
export function steerRequest(request: DjRequest, playing: DjSong, minute: number, how: Steer): DjRequest {
  if (request.curve && request.minutes) return { ...request, curve: bendRest(request.curve, minute / request.minutes, how === "same" ? null : how === "livelier" ? STEER_STEP : -STEER_STEP, playing.energy) };
  if (how === "same") return { ...request, arc: "steady", lift: 0, first: playing, genres: playing.genres, genreWanted: false, artist: undefined };
  const curve = arcTarget(request.arc, minute, request.minutes, request.first?.energy ?? null);
  const aim = inRange(curve + (request.lift ?? 0));
  const up = how === "livelier";
  // It should be livelier than what's heard now, and not only than the plan
  const from = !playing.energyKnown ? aim : up ? Math.max(aim, playing.energy) : Math.min(aim, playing.energy);
  return { ...request, lift: inRange(from + (up ? STEER_STEP : -STEER_STEP)) - curve };
}

/** How many songs an endless queue gets at a time. */
export const ENDLESS_BATCH = 20;
/** How long an endless queue takes to get where its mood is going. */
const ENDLESS_MINUTES = 60;

/** The energy to aim for after some minutes. */
export function arcTarget(arc: Arc, minute: number, minutes: number | null, start: number | null): number {
  const total = minutes ?? ENDLESS_MINUTES;
  const part = Math.min(1, minute / total);
  const wanted = {
    steady: start ?? 0.55,
    build: 0.15 + 0.8 * part,
    wind: 0.88 - 0.8 * part,
    wave: 0.5 + 0.38 * Math.sin((minute / Math.max(24, Math.min(40, total / 1.5))) * 2 * Math.PI),
  }[arc];
  if (start === null) return wanted;
  // Leaves the first song's mood slowly
  const away = Math.min(1, part / 0.25);
  return start + (wanted - start) * away;
}

const minutesOf = (song: DjSong) => (song.track.durationMs || USUAL_MS) / 60_000;
export const planMinutes = (plan: DjSong[]) => plan.reduce((sum, s) => sum + minutesOf(s), 0);

/** How long ago it was played, as a reason to pick it or not. Lower is better. */
function freshness(song: DjSong, now: number): number {
  const favorite = song.favorite ? -0.18 : 0;
  if (!song.last) return favorite - 0.04;
  const days = (now - song.last) / DAY_MS;
  if (days < 1) return favorite + 0.6;
  if (days < 7) return favorite + 0.15;
  return favorite - (days > 120 ? 0.2 : 0);
}

const fits = (a: DjSong, b: DjSong) => tempoClash(a.bpm, b.bpm) + 0.55 * keyClash(a.key, b.key);

/** Hour-long mixes and short skits would break the flow. */
const suits = ({ track }: DjSong) => !track.missing && (!track.durationMs || (track.durationMs >= 60_000 && track.durationMs <= 900_000));

/** How many songs have to pass before an artist comes back. */
const artistGap = (artists: number) => Math.min(6, Math.floor((artists - 1) / 2));

/**
 * Picks one song after another: each one fits the last in tempo and key, and the mood of that moment.
 * `before` are songs that already played or are waiting, for an endless queue that goes on.
 */
export function planQueue(songs: DjSong[], request: DjRequest, before: DjSong[] = []): DjSong[] {
  const { arc, minutes, curve, first, artist, genres = [], genreWanted, now, lift = 0 } = request;
  const random = seeded(request.seed + before.length);
  const pool = songs.filter(suits);
  const gap = artistGap(new Set(pool.map((s) => s.artist)).size);
  const wantedGenres = new Set(genres);
  const base = pool.map(
    (s) =>
      freshness(s, now) -
      (wantedGenres.size > 0 && s.genres.some((g) => wantedGenres.has(g)) ? (genreWanted ? 1.4 : 0.3) : 0) -
      (artist && s.artist === artist ? 0.7 : 0)
  );
  const heard = new Set(before.map((s) => s.name));
  const used = pool.map((s) => heard.has(s.name));
  const plan: DjSong[] = [];
  let minute = request.at ?? planMinutes(before);
  const enough = () => (minutes === null ? plan.length >= ENDLESS_BATCH : minute >= minutes);
  const add = (song: DjSong) => {
    plan.push(song);
    heard.add(song.name);
    minute += minutesOf(song);
  };

  if (first && before.length === 0) add(first);
  const start = first?.energy ?? null;
  while (!enough()) {
    const all = [...before.slice(-gap - 1), ...plan.slice(-gap - 1)];
    const last = all[all.length - 1];
    const recent = new Set(all.slice(-gap || all.length).map((s) => s.artist));
    if (gap === 0) recent.clear();
    // The artist that was asked for may come back sooner
    if (artist && gap > 1 && !all.slice(-2).some((s) => s.artist === artist)) recent.delete(artist);
    const target = curve && minutes ? curveAt(curve, minute / minutes) : inRange(arcTarget(arc, minute, minutes, start) + lift);

    let best = -1;
    let bestScore = Infinity;
    for (let i = 0; i < pool.length; i++) {
      if (used[i]) continue;
      const song = pool[i];
      let score = base[i] + Math.abs(song.energy - target) * (song.energyKnown ? 3 : 1) + random() * 0.22;
      // Only when nobody else is left
      if (recent.has(song.artist)) score += 10;
      if (score >= bestScore) continue;
      if (last) score += fits(last, song);
      if (score < bestScore) {
        if (heard.has(song.name)) {
          used[i] = true;
          continue;
        }
        best = i;
        bestScore = score;
      }
    }
    if (best < 0) break;
    used[best] = true;
    add(pool[best]);
  }
  return plan;
}

/** Another song for one place in the plan that fits both neighbors. Null when nothing else is left. */
export function swapSong(songs: DjSong[], plan: DjSong[], index: number, refused: ReadonlySet<string>, now: number): DjSong | null {
  const old = plan[index];
  const taken = new Set(plan.map((s) => s.name));
  const near = new Set(plan.slice(Math.max(0, index - 2), index + 3).filter((s) => s !== old).map((s) => s.artist));
  let best: DjSong | null = null;
  let bestScore = Infinity;
  for (const song of songs) {
    if (!suits(song) || taken.has(song.name) || refused.has(song.track.path)) continue;
    let score = freshness(song, now) + Math.abs(song.energy - old.energy) * 2;
    if (near.has(song.artist)) score += 10;
    if (index > 0) score += fits(plan[index - 1], song);
    if (index < plan.length - 1) score += fits(song, plan[index + 1]);
    if (score < bestScore) {
      best = song;
      bestScore = score;
    }
  }
  return best;
}
