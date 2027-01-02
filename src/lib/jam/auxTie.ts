import type { JamScore } from "@/lib/jam/protocol";

/** With fewer songs it's only chance. */
const SONGS = 2;

/** The two people who are first with exactly the same stars, once everyone had as many songs as the others. */
export function auxTie(board: JamScore[]): [JamScore, JamScore] | null {
  const [first, second, third] = board;
  if (!first || !second || first.stars !== second.stars || third?.stars === first.stars) return null;
  return first.songs >= SONGS && board.every((person) => person.songs === first.songs) ? [first, second] : null;
}
