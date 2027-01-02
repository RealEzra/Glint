/** Which of many thousand names are somewhere in a long text. */

/** Places for the marks. Two pieces can share one, and then a name is only looked for in vain. */
const SIZE = 1 << 22;
const PIECE = 4;

const place = (text: string, at: number) =>
  (((text.charCodeAt(at) * 31 + text.charCodeAt(at + 1)) * 31 + text.charCodeAt(at + 2)) * 31 + text.charCodeAt(at + 3)) % SIZE;

/**
 * Looking for each name in the whole log took half a minute with a big library. This marks every four letters in a row
 * that the text has, and only looks for names made of those. Names shorter than four letters are never found.
 */
export function namesIn(text: string, names: readonly string[]): string[] {
  const marks = new Uint8Array(SIZE);
  for (let i = 0; i + PIECE <= text.length; i++) marks[place(text, i)] = 1;
  const isThere = (name: string) => {
    if (name.length < PIECE) return false;
    for (let i = 0; i + PIECE <= name.length; i++) if (!marks[place(name, i)]) return false;
    return text.includes(name);
  };
  return names.filter((name) => isThere(name) || (/["\\\n\t]/.test(name) && isThere(JSON.stringify(name).slice(1, -1))));
}
