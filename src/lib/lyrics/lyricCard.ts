/** Where the lyrics go on the card: under the song's name and above "Glint". */
const TOP = 370;
const BOTTOM = 886;
const WIDTH = 824;
const LARGEST = 48;
const SMALLEST = 20;

export interface CardText {
  size: number;
  rows: { text: string; y: number }[];
}

/** Breaks a line at spaces, or inside a word that's wider than the card, as in Japanese. */
function wrap(line: string, fits: (text: string) => boolean): string[] {
  const rows: string[] = [];
  let current = "";
  for (const word of line.split(/\s+/)) {
    const longer = current ? `${current} ${word}` : word;
    if (fits(longer)) {
      current = longer;
      continue;
    }
    if (current) rows.push(current);
    current = "";
    for (const char of fits(word) ? [word] : word) {
      if (current && !fits(current + char)) {
        rows.push(current);
        current = "";
      }
      current += char;
    }
  }
  return current ? [...rows, current] : rows;
}

/** Makes the lyrics as large as they can be without running off the card. `measure` gives a text's width at a font size. */
export function fitCardText(lines: string[], measure: (text: string, size: number) => number): CardText {
  for (let size = LARGEST; ; size -= 2) {
    const rows: CardText["rows"] = [];
    let y = TOP;
    for (const line of lines) {
      for (const text of wrap(line, (t) => measure(t, size) <= WIDTH)) {
        rows.push({ text, y: Math.round(y) });
        y += (size * 64) / 48;
      }
      y += (size * 18) / 48;
    }
    if (size <= SMALLEST || (rows[rows.length - 1]?.y ?? 0) <= BOTTOM) return { size, rows };
  }
}

/** Keeps letters of every alphabet. */
export function cardFileName(title: string): string {
  const name = Array.from(title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "")).slice(0, 80).join("");
  return name ? `${name}_lyrics.png` : "lyric_card.png";
}
