/** Who made a song, sorted the way music apps show it, whether that comes from the internet or from a music file. */

export interface CreditedPerson {
  name: string;
  /** What they did, such as "Guitar". Empty when the group's title already says it. */
  roles: string[];
}

export interface CreditGroup {
  title: string;
  people: CreditedPerson[];
}

const TITLES = { performed: "Performed by", written: "Written by", produced: "Produced by", sound: "Recording and mixing" } as const;
type Group = keyof typeof TITLES;

/** People around the music, and not in it. */
const NOT_MUSIC = /\b(crew|supervis|transfer|coordinat|management|manager|booking|legal|photo|design|artwork|art direct|illustrat|liner notes|copyright|publish|label|a ?& ?r|contractor|copyist|stylist|marketing|consultant|technician|research|authoring|transcri|(film|video|creative|stage) direct)/i;

/** A producer who is also a "co-producer" is listed once, and "Written by" needs no "writer" below each name. */
const SAYS_NOTHING = /^(performer|performance|guest|solo|artist|main artist|music|written by|writer|songwriter|composer ?lyricist|produced by|producers?|music producer|record producer)$/i;

export function groupOf(role: string): Group | null {
  if (NOT_MUSIC.test(role)) return null;
  if (/\bproduc|\bremix/i.test(role)) return "produced";
  if (/writ|compos|lyric|librett|translat|arrang|orchestrat|\bwords\b/i.test(role)) return "written";
  if (/engineer|\bmix(ed|er|ing)?\b|master(ed|ing)\b|\brecord(ed|ing)\b|\bedit(ed|or|ing)?\b|lacquer|^(sound|audio|balance|dj-?mix)$/i.test(role)) return "sound";
  return "performed";
}

/** Roles that go without saying next to another one. */
const SAID_BETTER: Record<string, string> = { Vocals: "Lead vocals", "Main artist": "Featured artist" };

/** "drums (drum set)" says no more than drums, and "other vocals" no more than vocals. */
const tidyRole = (role: string) => {
  const plain = role.replace(/\s*\(.*\)$/, "").replace(/^other vocals$/i, "vocals").replace(/^keyboard$/i, "keyboards").trim();
  return plain && plain[0].toUpperCase() + plain.slice(1);
};

/** One list for everyone, who can come in any order and more than once. The song's own artists go first. */
export function groupPeople(entries: { name: string; role: string }[], artists: string[] = []): CreditGroup[] {
  const groups: Record<Group, Map<string, CreditedPerson>> = { performed: new Map(), written: new Map(), produced: new Map(), sound: new Map() };
  const add = (group: Group, name: string, role: string) => {
    const key = name.toLowerCase();
    const person = groups[group].get(key) ?? { name, roles: [] };
    groups[group].set(key, person);
    if (role && !person.roles.includes(role)) person.roles.push(role);
  };
  for (const name of artists) add("performed", name, "Main artist");
  for (const { name, role } of entries) {
    const group = name.trim() ? groupOf(role) : null;
    if (group) add(group, name.trim(), SAYS_NOTHING.test(role.trim()) ? "" : tidyRole(role));
  }
  return (Object.keys(TITLES) as Group[]).flatMap((group) => {
    const people = [...groups[group].values()].map((p) => ({ ...p, roles: p.roles.filter((r) => !p.roles.includes(SAID_BETTER[r])) }));
    return people.length > 0 ? [{ title: TITLES[group], people }] : [];
  });
}

/** What the music file says, in the same groups. */
export const groupFileCredits = (credits: { role: string; names: string[] }[]): CreditGroup[] =>
  groupPeople(credits.flatMap(({ role, names }) => names.map((name) => ({ name, role }))));

/** The first list, with whole groups it doesn't have from the second one. The same people are often written differently, so groups aren't mixed. */
export function fillGroups(first: CreditGroup[], second: CreditGroup[]): CreditGroup[] {
  return Object.values(TITLES).flatMap((title) => {
    const group = [first, second].map((all) => all.find((g) => g.title === title)).find(Boolean);
    return group ? [group] : [];
  });
}
