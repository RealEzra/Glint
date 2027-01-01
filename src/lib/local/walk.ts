/** A place on the floor plan. It's 100 wide and 64 high, and you always look to the top. */
export interface Spot {
  x: number;
  y: number;
}

/** Where you are, and where the speaker with the song is. */
export interface Walk extends Spot {
  speakerX: number;
  speakerY: number;
}

export const PLAN = { width: 100, height: 64 } as const;

export const ROOMS = [
  { id: "living", name: "Living room", x: 0, y: 0, width: 46, height: 38 },
  { id: "stadium", name: "Stadium", x: 46, y: 0, width: 54, height: 38 },
  { id: "next", name: "Next room", x: 0, y: 38, width: 34, height: 26 },
  { id: "pool", name: "Underwater", x: 34, y: 38, width: 66, height: 26 },
] as const;
export type RoomId = (typeof ROOMS)[number]["id"];

/** The rooms lie in a ring, so there are always two ways. */
export const DOORS: { x: number; y: number; between: readonly [RoomId, RoomId]; upright: boolean }[] = [
  { x: 46, y: 20, between: ["living", "stadium"], upright: true },
  { x: 78, y: 38, between: ["stadium", "pool"], upright: false },
  { x: 34, y: 51, between: ["pool", "next"], upright: true },
  { x: 14, y: 38, between: ["next", "living"], upright: false },
];

export const START: Walk = { x: 23, y: 26, speakerX: 23, speakerY: 7 };

/** How close to a wall anything gets. */
const MARGIN = 3;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number) => Math.round(value * 10) / 10;

export const inPlan = ({ x, y }: Spot): Spot => ({ x: round(clamp(x, MARGIN, PLAN.width - MARGIN)), y: round(clamp(y, MARGIN, PLAN.height - MARGIN)) });

export const roomAt = ({ x, y }: Spot): RoomId => ROOMS.find((r) => x < r.x + r.width && y < r.y + r.height)?.id ?? "pool";

const far = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);

/** The doors on the shortest way from one place to another. `room` is where it starts, for someone who stands in a door. */
export function doorsBetween(from: Spot, to: Spot, room = roomAt(from)): Spot[] {
  const end = roomAt(to);
  if (room === end) return [];
  const ways = [1, -1].map((step) => {
    const doors: Spot[] = [];
    let at: RoomId = room;
    let i = step === 1 ? DOORS.findIndex((d) => d.between[0] === room) : DOORS.findIndex((d) => d.between[1] === room);
    while (at !== end) {
      const door = DOORS[i];
      doors.push({ x: door.x, y: door.y });
      at = step === 1 ? door.between[1] : door.between[0];
      i = (i + step + DOORS.length) % DOORS.length;
    }
    return doors;
  });
  const [one, other] = ways.map((doors) => wayLength([from, ...doors, to]));
  return one <= other ? ways[0] : ways[1];
}

const wayLength = (spots: Spot[]) => spots.slice(1).reduce((sum, spot, i) => sum + far(spots[i], spot), 0);

/** What a song sounds like from somewhere. */
export interface Heard {
  /** From -1 for left to 1 for right. */
  pan: number;
  /** From 0 to 1. */
  level: number;
  /** Above this, there's nothing left, in hertz. */
  cutoff: number;
  /** How much it comes from behind, from 0 to 1. */
  behind: number;
  /** How much a room and a stadium answer. */
  room: number;
  hall: number;
}

const OPEN = 20_000;
const THROUGH_WALLS = 900;
/** A stadium has its own loudspeakers, so there the song is clear even when it plays at home. */
const STADIUM_CLEAR = 7000;
const UNDER_WATER = 420;
/** This close to a door, both rooms are heard. */
const DOORWAY = 6;
/** This close to the speaker, a song is as loud as it gets. */
const NEAR = 5;

function heardIn(room: RoomId, you: Spot, speaker: Spot): Heard {
  const doors = doorsBetween(you, speaker, room);
  const from = doors[0] ?? speaker;
  const away = far(you, from);
  // Right next to something, it's on both sides
  const clear = Math.min(1, away / 12);
  const side = away > 0 ? ((from.x - you.x) / away) * clear : 0;
  const behind = away > 0 ? Math.max(0, (from.y - you.y) / away) * clear : 0;
  const distance = Math.max(0, wayLength([you, ...doors, speaker]) - NEAR);
  const soundRoom = roomAt(speaker);

  const heard: Heard = { pan: side * 0.85, level: 1 / (1 + distance / 50), cutoff: OPEN, behind, room: 0, hall: 0 };
  if (doors.length > 0) {
    // Close to the open door, it's almost as if there was no wall
    const open = Math.exp(-away / 8);
    heard.cutoff = THROUGH_WALLS * (OPEN / THROUGH_WALLS) ** open * 0.7 ** (doors.length - 1);
    heard.level *= 0.7 + 0.3 * open;
  }
  if (room === "stadium") {
    heard.hall = 0.35 + 0.3 * Math.min(1, distance / 50);
    heard.cutoff = Math.max(STADIUM_CLEAR, Math.min(heard.cutoff, OPEN * 0.45 ** Math.min(1, distance / 50)));
    heard.level = Math.max(heard.level, 0.6);
  } else heard.room = { living: 0.2 * Math.min(1, distance / 20), next: 0.2, pool: 0.4 }[room];
  // It still rings in the hall it's played in
  if (soundRoom === "stadium" && room !== "stadium") heard.hall = 0.3;
  if (room === "pool") heard.cutoff = Math.min(heard.cutoff, UNDER_WATER);
  else if (soundRoom === "pool") heard.cutoff = Math.min(heard.cutoff, UNDER_WATER * 1.5);
  return heard;
}

/** Mixes two places. Frequencies are heard in steps that multiply. */
function mix(a: Heard, b: Heard, by: number): Heard {
  const part = (key: keyof Heard) => a[key] * (1 - by) + b[key] * by;
  return { pan: part("pan"), level: part("level"), behind: part("behind"), room: part("room"), hall: part("hall"), cutoff: a.cutoff * (b.cutoff / a.cutoff) ** by };
}

/** How the song sounds where you are. It changes smoothly on the way through a door. */
export function hearFrom({ speakerX, speakerY, ...you }: Walk): Heard {
  const speaker = { x: speakerX, y: speakerY };
  const room = roomAt(you);
  const here = heardIn(room, you, speaker);
  const door = DOORS.find((d) => d.between.includes(room) && far(d, you) < DOORWAY);
  if (!door) return here;
  const beyond = door.between[0] === room ? door.between[1] : door.between[0];
  return mix(here, heardIn(beyond, you, speaker), 0.5 * (1 - far(door, you) / DOORWAY));
}

/** The way through the doors, without where it starts. */
export const wayTo = (from: Spot, to: Spot): Spot[] => [...doorsBetween(from, to), to];

/** Goes on along a way. What's left of it comes back too. */
export function stepAlong(from: Spot, way: Spot[], length: number): { at: Spot; way: Spot[] } {
  let at = from;
  const left = [...way];
  while (left.length > 0) {
    const next = left[0];
    const gap = far(at, next);
    if (gap > length) return { at: { x: at.x + ((next.x - at.x) / gap) * length, y: at.y + ((next.y - at.y) / gap) * length }, way: left };
    length -= gap;
    at = next;
    left.shift();
  }
  return { at, way: left };
}

/** Somewhere to stroll to next: always another room. */
export function strollTo(from: Spot, random = Math.random): Spot {
  const rooms = ROOMS.filter((r) => r.id !== roomAt(from));
  const { x, y, width, height } = rooms[Math.min(rooms.length - 1, Math.floor(random() * rooms.length))];
  const inside = (start: number, size: number) => start + 6 + random() * (size - 12);
  return inPlan({ x: inside(x, width), y: inside(y, height) });
}

/** Reads a saved place. Null when it's damaged. */
export function readWalk(saved: unknown): Walk | null {
  const { x, y, speakerX, speakerY } = (saved ?? {}) as Partial<Record<keyof Walk, unknown>>;
  if (![x, y, speakerX, speakerY].every((v) => typeof v === "number" && Number.isFinite(v))) return null;
  const speaker = inPlan({ x: speakerX as number, y: speakerY as number });
  return { ...inPlan({ x: x as number, y: y as number }), speakerX: speaker.x, speakerY: speaker.y };
}

/** Says where you are, for the map and for screen readers. */
export function placeText({ speakerX, speakerY, ...you }: Walk): string {
  const here = roomAt(you);
  const there = roomAt({ x: speakerX, y: speakerY });
  const at: Record<RoomId, string> = { living: "in the living room", stadium: "in the stadium", next: "in the next room", pool: "underwater" };
  return here === there ? `You and the speaker are ${at[here]}` : `You're ${at[here]}, and the speaker is ${at[there]}`;
}
