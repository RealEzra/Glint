// deskthing-app uses this file too, so it can't import anything with "@/".
import { normalizeText } from "./local/libraryIndex";

/** What to call a song when asking a website about it. */
export interface NamedSong {
  title: string;
  artist: string;
}

const EXTRA = "remaster(ed)?|radio edit|(single|album|original|explicit) version|mono|stereo|bonus track";

/** Players add things to titles that other places leave out, such as "- Remastered 2011" and "(feat. Someone)". */
export function plainTitle(title: string): string {
  const plain = title
    .replace(/\s*[([](feat|ft|featuring|with)\b\.?[^)\]]*[)\]]/gi, "")
    .replace(/\s+(feat|ft|featuring)\b\.?\s.*$/i, "")
    .replace(new RegExp(`\\s*[([][^)\\]]*\\b(${EXTRA})\\b[^)\\]]*[)\\]]`, "gi"), "")
    .replace(new RegExp(`\\s+[-–—]\\s+[^-–—]*\\b(${EXTRA})\\b.*$`, "i"), "")
    .trim();
  return plain || title.trim();
}

/** Ignores accents, capitals and punctuation, which are often typed differently. Vowel signs, as in Hindi and Thai, make another word. */
export function compact(text: string): string {
  const plain = normalizeText(plainTitle(text));
  return plain.replace(/[^\p{L}\p{N}\p{M}]/gu, "") || plain;
}

/** The main artist, since some players list everyone and others only the first. */
export const mainArtist = (artist: string) => {
  const first = artist.replace(/\s+(feat|ft|featuring)\b.*$/i, "").split(/[,;]/)[0].trim();
  return /^unknown artist$/i.test(first) ? "" : first;
};

/** What video titles say about the video instead of the song. */
const VIDEO_NOTE = /\b(official|video|audio|lyrics?|visuali[sz]er|4k|hd|hq|mv|m\/v|upgrade|explicit)\b/i;
/** Notes about the release, which other places leave out. */
const RELEASE_NOTE = /\s*\(\s*(from\s+["“'‘]|deluxe\b|clean\b|explicit\b|prod\.?\s)[^()]*\)|\s+-\s+from\s+["“'‘].*$/gi;
/** After a dash these name a version of the song before it, not a song by an artist. */
const VERSION_ONLY = /^((\d{4}\s+)?(remaster(ed)?|mono|stereo|radio edit|(single|album|original|explicit|acoustic|live) version)\b.*|live|live (at|from|in|on)\b.*|acoustic|remix)$/i;

/** YouTube channels: "Queen Official", "HozierVEVO", "Adele - Topic", and "Группа КИНО", which means the band Kino. */
const channelArtist = (channel: string) =>
  channel.replace(/\s+-\s+Topic$/i, "").replace(/\s*VEVO$/i, "").replace(/\s+Official$/i, "").replace(/^группа\s+/i, "").trim() || channel;

const bare = (name: string) => {
  const plain = compact(name);
  return plain.replace(/^the/, "").replace(/(vevo|official|topic)$/, "") || plain;
};

function withoutNotes(title: string): string {
  let text = title.replace(/[（［【]/g, " (").replace(/[）］】]/g, ") ").replace(/\[/g, "(").replace(/\]/g, ")");
  // Brackets can be inside brackets
  for (let before = ""; before !== text; ) {
    before = text;
    text = text.replace(/\s*\(([^()]*)\)/g, (all, inside: string) => (VIDEO_NOTE.test(inside) || !inside.trim() ? " " : all));
  }
  return text
    .replace(/\s*[|｜]\s*([^|｜]*)$/, (all, last: string) => (VIDEO_NOTE.test(last) ? "" : all))
    .replace(/\s+official\s+((music|lyrics?)\s+)?(video|mv|m\/v|audio)\s*$/i, "")
    .replace(/\s+(mv|m\/v)\s*$/i, "")
    .replace(/\s*\p{Extended_Pictographic}+\s*/gu, " ")
    .replace(/\s*(\/\/|\|\|)\s*/g, " - ")
    .replace(/\s+(with\s+)?lyrics?\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

const tidyTitle = (title: string) => plainTitle(title.replace(RELEASE_NOTE, "")).replace(/\s+[-–—]\s+\d{4}$/, "");

/** "Song (Live at Wembley)" and "Song - Live", which others may call just "Song". */
export const withoutLive = (title: string) => {
  const song = title.replace(/\s*\(([^()]*)\)|\s+[-–—]\s+(.+)$/g, (all, inside?: string, after?: string) => (LIVE.test(inside ?? after ?? "") ? "" : all)).trim();
  return song || title;
};

/**
 * The names a song may really have, best guess first. Videos and files without tags put the artist in the title,
 * such as "Artist - Song (Official Video)". Empty when no artist can be told, since many songs share a title.
 */
export function readSongNames(title: string, artist: string, album = ""): NamedSong[] {
  const names = readNames(title, artist, album);
  const song = names[0] && withoutLive(names[0].title);
  return song && song !== names[0].title ? [...names, { title: song, artist: names[0].artist }] : names;
}

function readNames(title: string, artist: string, album: string): NamedSong[] {
  const main = channelArtist(mainArtist(artist));
  const names: NamedSong[] = [];
  const add = (song: string, by: string) => {
    const name = { title: tidyTitle(song), artist: mainArtist(by) };
    if (name.title && name.artist && !names.some((n) => compact(n.title) === compact(name.title) && compact(n.artist) === compact(name.artist))) names.push(name);
  };
  // With an album the title is only the song's, so "Song - Live" isn't by someone called Song
  if (album) {
    add(title, main);
    return names;
  }

  let text = withoutNotes(title);
  // "01 - Artist - Song" is how files are often named
  if (!main) text = text.replace(/^\d{1,2}\s*[-–—.]\s+(?=.+\s[-–—]\s)/, "");
  const dash = text.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dash) {
    const [, left, right] = dash;
    // The title spells it better than a channel such as "TheWeekndVEVO"
    if (main && bare(right) === bare(main)) add(left, right);
    else if (main && bare(left) === bare(main)) add(right, left);
    else if (VERSION_ONLY.test(right)) add(left, main);
    else {
      add(right, left);
      add(left, right);
    }
    return names;
  }

  // Titles such as "Stand by Me" look like this too, so what the player says goes first
  add(text, main);
  const quoted = text.match(/^(.+?)\s*[「『'"“‘](.+?)[」』'"”’]$/);
  const by = text.match(/^(.+)\s+by\s+(.+)$/i);
  if (quoted) add(quoted[2], quoted[1].replace(/\s*\([^()]*\)$/, ""));
  else if (by) add(by[1], by[2]);
  return names;
}

/** Words that make another recording. "live" is handled apart, because either side may leave it out. */
const OTHER_VERSIONS: [string, RegExp][] = [
  ["remix", /\b(re-?mix|mix|edit|bootleg|mashup)\b/i],
  ["cover", /\b(cover|karaoke|instrumental|originally performed|tribute|piano|backing|a ?cappella)\b/i],
  ["speed", /\b(slowed|sped[ -]up|speed[ -]up|nightcore|8d|reverb)\b/i],
  ["long", /\b(10 minute|extended)\b/i],
  ["demo", /\b(demo|rehearsal|outtake)\b/i],
];
const LIVE = /\b(live|unplugged|acoustic|session|concert|ao vivo|en vivo|en directo|tiny desk|festival|stadium|arena|tour|lollapalooza|coachella|glastonbury)\b|ライブ/i;
/** Album names use "live" in other ways too, as in "Live Through This". */
const LIVE_ALBUM = /\blive (at|from|in|on)\b|[([]live\b|\blive[)\]]|\b(unplugged|in concert|ao vivo|en vivo|en directo)\b/i;
const LANGUAGE = /\b(korean|japanese|english|chinese|mandarin|spanish|french|german|italian|portuguese)\s+ver(sion|\.|\b)/i;
const PART = /\b(?:pt|part)\.?\s*(\d+|[ivx]+)\b/i;
const ROMAN = ["", "i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"];

/** Which version of a song a name means. */
export interface SongVersion {
  /** Such as "remix". Two names with different kinds are different recordings. */
  kind: string;
  /** The number in "Part 2". Not everyone writes it. */
  part: string | null;
  live: boolean;
}

export function readVersion(title: string, album = ""): SongVersion {
  const text = title.replace(/\b(radio|single|video) edit\b/gi, "");
  const part = text.match(PART)?.[1].toLowerCase();
  const language = text.match(LANGUAGE)?.[1].toLowerCase();
  const kinds = OTHER_VERSIONS.filter(([, words]) => words.test(text)).map(([kind]) => kind);
  if (language) kinds.push(language);
  return { kind: kinds.join(), part: part ? String(ROMAN.indexOf(part) > 0 ? ROMAN.indexOf(part) : part) : null, live: LIVE.test(text) || LIVE_ALBUM.test(album) };
}

/** Whether two names can be the same recording, apart from one being live. */
export const sameVersion = (a: SongVersion, b: SongVersion) => a.kind === b.kind && (!a.part || !b.part || a.part === b.part);

const SCRIPTS = [
  /\p{Script=Cyrillic}/u, /[\p{Script=Hiragana}\p{Script=Katakana}]/u, /\p{Script=Hangul}/u, /\p{Script=Greek}/u,
  /\p{Script=Arabic}/u, /\p{Script=Hebrew}/u, /\p{Script=Thai}/u,
];

/** False when the title has letters, such as Cyrillic, that the lyrics don't have at all. Then they're likely a translation. */
export const scriptFits = (title: string, lyrics: string) => !lyrics.trim() || SCRIPTS.every((script) => !script.test(title) || script.test(lyrics));
