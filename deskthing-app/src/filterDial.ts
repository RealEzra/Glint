// What the dial does in the Remix view, apart from how it looks.

/** One click of the dial. Twenty go from one side to the other. */
const STEP = 10;

/** In percent, from only bass to only treble. It passes the middle exactly. */
export const turnFilter = (filter: number, by: 1 | -1) => Math.max(-100, Math.min(100, filter + by * STEP));

/** What the filter does to the song, for people who don't know filters. */
export function filterWords(filter: number): string {
  if (filter === 0) return "The song as it is";
  const much = Math.abs(filter) >= 70 ? "only" : Math.abs(filter) >= 30 ? "mostly" : "a little more";
  return `${much[0].toUpperCase()}${much.slice(1)} ${filter < 0 ? "bass" : "treble"}`;
}
