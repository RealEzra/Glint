import type { JamEntry, JamMember } from "./protocol";

/** Whose turn comes after this member's song, and whether their song is ready. Null when nobody else is here. */
export function whoIsNext(members: JamMember[], queue: Pick<JamEntry, "by" | "duel">[], by: number): { member: JamMember; ready: boolean } | null {
  const others = members.filter((m) => m.here && m.id !== by).sort((a, b) => a.id - b.id);
  const member = others.find((m) => m.id > by) ?? others[0];
  return member ? { member, ready: queue.some((song) => song.by === member.id && !song.duel) } : null;
}
