/** Room for lyrics, and how large they can get. */
export interface TextBox {
  top: number;
  bottom: number;
  width: number;
  largest: number;
  smallest: number;
  /** Makes the rows of a line about equally long, so no word is left alone on the last one. */
  balanced?: boolean;
}

/** Where the lyrics go on the card: under the song's name and above "Glint". */
const CARD: TextBox = { top: 370, bottom: 886, width: 824, largest: 48, smallest: 20 };

export interface CardText {
  size: number;
  rows: { text: string; y: number; line: number }[];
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
export function fitText(lines: string[], measure: (text: string, size: number) => number, box = CARD): CardText {
  for (let size = box.largest; ; size -= 2) {
    const rows: CardText["rows"] = [];
    let y = box.top;
    lines.forEach((line, i) => {
      const wrapTo = (width: number) => wrap(line, (t) => measure(t, size) <= width);
      let texts = wrapTo(box.width);
      for (let width = box.width * 0.96; box.balanced && texts.length > 1 && width > box.width / 2; width *= 0.96) {
        const narrower = wrapTo(width);
        if (narrower.length > texts.length) break;
        texts = narrower;
      }
      for (const text of texts) {
        rows.push({ text, y: Math.round(y), line: i });
        y += (size * 64) / 48;
      }
      y += (size * 18) / 48;
    });
    if (size <= box.smallest || (rows[rows.length - 1]?.y ?? 0) <= box.bottom) return { size, rows };
  }
}

/** Keeps letters of every alphabet. */
export function cardFileName(title: string, extension = "png"): string {
  const name = Array.from(title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "")).slice(0, 80).join("");
  return name ? `${name}_lyrics.${extension}` : `lyric_card.${extension}`;
}
