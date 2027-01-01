/** The text for `now-playing.txt`: what the streamer wrote, with the song filled in. */

export interface SongWords {
  title: string;
  artist: string;
  album: string;
}

const PLACE = /\{(title|artist|album)\}/gi;

/** One line, since a line break in a tag would move everything below it. */
const oneLine = (text: string) => text.replace(/[\s\p{Cc}]+/gu, " ").trim();

/** What a song has no word for goes away together with the text that joined it to the rest. */
function fillLine(line: string, words: SongWords): string | null {
  const names = [...line.matchAll(PLACE)].map((m) => m[1].toLowerCase() as keyof SongWords);
  if (names.length === 0) return line;
  // One more than there are names: before, between and after them
  const between = line.split(/\{(?:title|artist|album)\}/i);
  const kept = names.map((name, at) => ({ at, text: oneLine(words[name]) })).filter((k) => k.text);
  if (kept.length === 0) return null;
  const last = kept[kept.length - 1];
  const start = kept[0].at === 0 ? between[0] : between[0].replace(/[([{"“]\s*$/, "");
  const end = last.at === names.length - 1 ? between[names.length] : between[names.length].replace(/^\s*[)\]}"”]/, "");
  return start + kept.map((k, i) => k.text + (i < kept.length - 1 ? between[k.at + 1] : "")).join("") + end;
}

export function songText(template: string, song: SongWords): string {
  const artist = /^unknown artist$/i.test(song.artist.trim()) ? "" : song.artist;
  const lines = template.split(/\r?\n/).map((line) => fillLine(line, { ...song, artist }));
  return lines.filter((line) => line !== null).join("\n").trim();
}
