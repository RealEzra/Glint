/** Players report again and again, mostly without news. Keeping the old objects then means nothing is drawn again. */

/** Compares one level deep. */
export function sameFields(a: object, b: object): boolean {
  const [x, y] = [a, b] as Record<string, unknown>[];
  const keys = Object.keys(y);
  return keys.length === Object.keys(x).length && keys.every((k) => Object.is(x[k], y[k]));
}

/** The old item when the new one is no different. */
export const keepItem = <T extends object>(old: T | null, next: T): T => (old && sameFields(old, next) ? old : next);

/** The old list when nothing in it changed, and otherwise the new one with the old items that are still the same. */
export function keepList<T extends object>(old: T[], next: T[]): T[] {
  const list = next.map((item, i) => keepItem(old[i] ?? null, item));
  return list.length === old.length && list.every((item, i) => item === old[i]) ? old : list;
}

/** Whether a store would be any different with these values. */
export function changes<S extends object>(now: S, patch: Partial<S>): boolean {
  return (Object.keys(patch) as (keyof S)[]).some((k) => !Object.is(now[k], patch[k]));
}
