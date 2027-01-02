/** Drops that someone put in another place, for each song. Times are in seconds of the song, so they stay right when the beats are counted anew. */
const KEY = "glint_drops_v1";
const MOST_SONGS = 300;
const MOST_DROPS = 64;

type Kept = [path: string, drops: number[]][];

/** What was saved, without anything that can't be right. */
export function readDrops(text: string | null): Kept {
  try {
    const saved: unknown = JSON.parse(text ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved
      .filter((entry): entry is [string, unknown[]] => Array.isArray(entry) && typeof entry[0] === "string" && Array.isArray(entry[1]))
      .map(([path, drops]) => [path, drops.filter((at): at is number => typeof at === "number" && Number.isFinite(at) && at >= 0).slice(0, MOST_DROPS)]);
  } catch {
    return [];
  }
}

/** With this song's drops last. Null forgets them, and the songs that were changed longest ago make room. */
export const withDrops = (kept: Kept, path: string, drops: number[] | null): Kept =>
  [...kept.filter(([other]) => other !== path), ...(drops ? [[path, drops.slice(0, MOST_DROPS)] as Kept[number]] : [])].slice(-MOST_SONGS);

const load = () => {
  try {
    return readDrops(localStorage.getItem(KEY));
  } catch {
    return [];
  }
};

/** Null when nobody changed them. */
export const ownDrops = (path: string): number[] | null => load().find(([other]) => other === path)?.[1] ?? null;

export function keepDrops(path: string, drops: number[] | null) {
  try {
    localStorage.setItem(KEY, JSON.stringify(withDrops(load(), path, drops)));
  } catch {
    // They stay until Glint closes
  }
}
