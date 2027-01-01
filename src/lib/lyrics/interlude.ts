/** Lyrics can be on screen in several places at once, and each follows the song by itself. */
const inside = new Set<object>();

/** For screens that open in the middle of one. */
export const inInterlude = () => inside.size > 0;

/** Tells the rest of Glint when a long instrumental part starts and ends, as "glint:interlude" on the window. */
export function setInterlude(source: object, active: boolean): void {
  const before = inside.size > 0;
  if (active) inside.add(source);
  else inside.delete(source);
  const now = inside.size > 0;
  if (now !== before) window.dispatchEvent(new CustomEvent("glint:interlude", { detail: { active: now } }));
}
