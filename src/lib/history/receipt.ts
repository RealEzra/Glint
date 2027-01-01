import { count, timeWords } from "@/lib/history/yearReview";
import { CARD_HEIGHT, CARD_WIDTH, star } from "@/lib/history/yearCards";

export interface ReceiptData {
  rangeLabel: string;
  /** When it's "printed". */
  at: number;
  /** The top songs, in the order they should have. */
  songs: { name: string; artist: string; plays: number; ms: number }[];
  totalMs: number;
  totalPlays: number;
  uniqueSongs: number;
  uniqueArtists: number;
}

const PAPER = { width: 800, color: "#fbf9f4", edge: 60, tooth: 20, bite: 13 };
const LEFT = (CARD_WIDTH - PAPER.width) / 2 + PAPER.edge;
const RIGHT = CARD_WIDTH - LEFT;
const INNER = RIGHT - LEFT;
/** Space above and below the paper. */
const TABLE = 70;
const INK = "#2a2926";
const PALE = "#6d6a63";
const FONT = 'ui-monospace, "Cascadia Mono", Consolas, "SF Mono", Menlo, "Roboto Mono", "DejaVu Sans Mono", monospace, system-ui';

export type Measure = (text: string, size: number, weight: number) => number;

export type Mark =
  | { kind: "text"; text: string; x: number; y: number; size: number; weight: number; color: string; align: "left" | "right" | "center" }
  | { kind: "dashes"; y: number }
  | { kind: "star"; y: number; size: number }
  | { kind: "bar"; x: number; y: number; width: number; height: number };

/** Isolated, so right-to-left names and their "…" keep their own order. */
const isolate = (text: string) => `\u2068${text}\u2069`;

/** Whole characters as people see them, so no emoji, flag or accent is cut in half. */
function characters(text: string): string[] {
  const { Segmenter } = Intl as unknown as { Segmenter?: new () => { segment: (text: string) => Iterable<{ segment: string }> } };
  return Segmenter ? Array.from(new Segmenter().segment(text), (s) => s.segment) : Array.from(text);
}

/** Breaks text into lines that fit, at spaces where it can. What doesn't fit on the last line ends in "…". */
export function fitLines(text: string, most: number, fits: (line: string) => boolean): string[] {
  let rest = characters(text.replace(/\s+/g, " ").trim()).slice(0, 300);
  const lines: string[] = [];
  /** How many characters from the start fit, with something after them. */
  const room = (end: string) => {
    let low = 0;
    let high = rest.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (fits(rest.slice(0, middle).join("").trimEnd() + end)) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  while (rest.length > 0) {
    let n = room("");
    if (n === rest.length) return [...lines, rest.join("")];
    if (lines.length === most - 1) return [...lines, `${rest.slice(0, room("…")).join("").trimEnd()}…`];
    // Japanese and Chinese have no spaces, and one very long word has to break somewhere too
    const space = rest[n] === " " ? n : rest.slice(0, n).lastIndexOf(" ");
    if (space > n / 3) n = space;
    n = Math.max(1, n);
    lines.push(rest.slice(0, n).join("").trimEnd());
    rest = rest.slice(n);
    while (rest[0] === " ") rest.shift();
  }
  return lines;
}

/** Hundredths of a minute, so the prices add up to the total. */
const cents = (ms: number) => Math.round(ms / 600);
const price = (amount: number) => (amount / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The same numbers for the same receipt. */
function numbers(seed: string) {
  let n = 2166136261;
  for (const c of seed) n = Math.imul(n ^ c.codePointAt(0)!, 16777619);
  return () => {
    n = Math.imul(n ^ (n >>> 15), 2246822507) + 0x9e3779b9;
    return ((n ^ (n >>> 13)) >>> 0) / 2 ** 32;
  };
}

/** Where everything on the paper goes, and how tall the picture is. */
export function layOutReceipt(data: ReceiptData, measure: Measure): { marks: Mark[]; height: number } {
  const marks: Mark[] = [];
  let y = TABLE + 96;

  type Style = { size: number; weight?: number; color?: string; align?: "left" | "right" | "center"; width?: number; lines?: number };
  /** Writes one or more lines, the first at `y`. Returns how many. */
  const write = (text: string, x: number, { size, weight = 500, color = INK, align = "left", width = INNER, lines = 1 }: Style) => {
    const all = fitLines(text, lines, (line) => measure(isolate(line), size, weight) <= width);
    all.forEach((line, i) => marks.push({ kind: "text", text: isolate(line), x, y: y + i * Math.round(size * 1.3), size, weight, color, align }));
    return all.length;
  };
  const center = (text: string, style: Style) => write(text, CARD_WIDTH / 2, { align: "center", ...style });
  const row = (label: string, value: string, style: Style) => {
    const taken = measure(isolate(value), style.size, style.weight ?? 500);
    write(value, RIGHT, { ...style, align: "right" });
    write(label, LEFT, { ...style, width: INNER - taken - 24 });
  };
  const dashes = () => {
    marks.push({ kind: "dashes", y });
    y += 50;
  };

  marks.push({ kind: "star", y: y - 12, size: 62 });
  y += 72;
  center("GLINT RECORDS", { size: 50, weight: 700 });
  y += 44;
  center("Local copy", { size: 26, color: PALE });
  y += 62;
  const date = new Date(data.at);
  row(data.rangeLabel, date.toLocaleDateString(undefined, { dateStyle: "medium" }), { size: 26 });
  y += 34;
  dashes();

  const amounts = data.songs.map((s) => cents(s.ms));
  const otherSongs = Math.max(0, data.uniqueSongs - data.songs.length);
  const otherAmount = otherSongs > 0 ? cents(Math.max(0, data.totalMs - data.songs.reduce((sum, s) => sum + s.ms, 0))) : 0;
  const total = amounts.reduce((sum, a) => sum + a, 0) + otherAmount;

  const plays = data.songs.map((s) => `${s.plays.toLocaleString()}×`);
  const widest = (texts: string[], size: number, weight: number) => Math.max(0, ...texts.map((t) => measure(isolate(t), size, weight)));
  const nameAt = LEFT + Math.max(widest(plays, 28, 500), widest(["PLAYS"], 22, 500)) + 26;
  const priceWidth = Math.max(widest([...amounts, otherAmount].map(price), 28, 600), widest(["MINUTES"], 22, 500));
  const nameWidth = RIGHT - priceWidth - 28 - nameAt;

  write("PLAYS", LEFT, { size: 22, color: PALE });
  write("SONG", nameAt, { size: 22, color: PALE, width: nameWidth });
  write("MINUTES", RIGHT, { size: 22, color: PALE, align: "right" });
  y += 50;
  data.songs.forEach((song, i) => {
    write(plays[i], LEFT, { size: 28 });
    write(price(amounts[i]), RIGHT, { size: 28, weight: 600, align: "right" });
    y += write(song.name, nameAt, { size: 28, weight: 600, width: nameWidth, lines: 2 }) * 36;
    if (song.artist.trim()) {
      write(song.artist, nameAt, { size: 24, color: PALE, width: nameWidth });
      y += 32;
    }
    y += 20;
  });
  if (otherSongs > 0) {
    write("+", LEFT, { size: 28 });
    write(price(otherAmount), RIGHT, { size: 28, weight: 600, align: "right" });
    write(count(otherSongs, data.songs.length > 0 ? "more song" : "song"), nameAt, { size: 28, width: nameWidth });
    y += 56;
  }
  y -= 14;
  dashes();

  row("Plays", data.totalPlays.toLocaleString(), { size: 28 });
  y += 42;
  row("Songs", data.uniqueSongs.toLocaleString(), { size: 28 });
  y += 42;
  row("Artists", data.uniqueArtists.toLocaleString(), { size: 28 });
  y += 74;
  row("TOTAL", price(total), { size: 50, weight: 700 });
  y += 42;
  const { big, rest } = timeWords(data.totalMs);
  write(`${big} ${rest}`, RIGHT, { size: 24, color: PALE, align: "right" });
  y += 40;
  dashes();

  y += 14;
  center("Thank you for listening", { size: 28 });
  y += 46;
  const random = numbers(JSON.stringify([data.rangeLabel, data.totalMs, data.songs.map((s) => s.name)]));
  const [barsFrom, barsTo] = [CARD_WIDTH / 2 - 250, CARD_WIDTH / 2 + 250];
  for (let x = barsFrom; x < barsTo; ) {
    const width = Math.min(barsTo - x, 4 * (1 + Math.floor(random() ** 2 * 3.99)));
    marks.push({ kind: "bar", x, y, width, height: 104 });
    x += width + 4 * (1 + Math.floor(random() ** 2 * 2.99));
  }
  y += 142;
  const digits = (n: number, length: number) => String(n).padStart(length, "0");
  center(`${date.getFullYear()} ${digits(date.getMonth() + 1, 2)}${digits(date.getDate(), 2)} ${digits(data.totalPlays, 6)}`, { size: 24, color: PALE });
  return { marks, height: Math.max(CARD_HEIGHT, y + 74 + TABLE) };
}

/** A strip of paper that was torn off at both ends. */
function paper(ctx: CanvasRenderingContext2D, height: number) {
  const left = (CARD_WIDTH - PAPER.width) / 2;
  const right = left + PAPER.width;
  const [top, bottom] = [TABLE, height - TABLE];
  ctx.beginPath();
  ctx.moveTo(left, top + PAPER.bite);
  for (let x = left; x < right; x += PAPER.tooth) {
    ctx.lineTo(x + PAPER.tooth / 2, top);
    ctx.lineTo(x + PAPER.tooth, top + PAPER.bite);
  }
  for (let x = right; x > left; x -= PAPER.tooth) {
    ctx.lineTo(x, bottom - PAPER.bite);
    ctx.lineTo(x - PAPER.tooth / 2, bottom);
  }
  ctx.lineTo(left, bottom - PAPER.bite);
  ctx.closePath();
}

/** Draws the most played songs as a receipt from a record store. It's as tall as its songs need. */
export function drawReceipt(canvas: HTMLCanvasElement, data: ReceiptData) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const setFont = (size: number, weight: number) => (ctx.font = `${weight} ${size}px ${FONT}`);
  const { marks, height } = layOutReceipt(data, (text, size, weight) => {
    setFont(size, weight);
    return ctx.measureText(text).width;
  });
  canvas.width = CARD_WIDTH;
  canvas.height = height;

  const table = ctx.createLinearGradient(0, 0, CARD_WIDTH * 0.45, height);
  table.addColorStop(0, "#104c54");
  table.addColorStop(0.55, "#0a2233");
  table.addColorStop(1, "#060d18");
  ctx.fillStyle = table;
  ctx.fillRect(0, 0, CARD_WIDTH, height);

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = PAPER.color;
  paper(ctx, height);
  ctx.fill();
  ctx.restore();
  // Paper from a roll never lies quite flat
  const curl = ctx.createLinearGradient(0, TABLE, 0, height - TABLE);
  curl.addColorStop(0, "rgba(90,80,60,0.13)");
  curl.addColorStop(0.09, "rgba(90,80,60,0)");
  curl.addColorStop(0.88, "rgba(90,80,60,0)");
  curl.addColorStop(1, "rgba(90,80,60,0.16)");
  ctx.fillStyle = curl;
  ctx.fill();

  for (const mark of marks) {
    if (mark.kind === "text") {
      setFont(mark.size, mark.weight);
      ctx.fillStyle = mark.color;
      ctx.textAlign = mark.align;
      ctx.fillText(mark.text, mark.x, mark.y);
    } else if (mark.kind === "star") star(ctx, CARD_WIDTH / 2, mark.y, mark.size, INK);
    else if (mark.kind === "bar") {
      ctx.fillStyle = INK;
      ctx.fillRect(mark.x, mark.y, mark.width, mark.height);
    } else {
      ctx.fillStyle = PALE;
      for (let x = LEFT; x < RIGHT; x += 17) ctx.fillRect(x, mark.y, Math.min(10, RIGHT - x), 2);
    }
  }
}

/** The same in words, for people who can't see the picture. */
export function receiptText({ rangeLabel, songs, totalMs, totalPlays }: Omit<ReceiptData, "at">): string {
  const { big, rest } = timeWords(totalMs);
  const list = songs.map((s) => `${s.name}${s.artist ? ` by ${s.artist}` : ""}, ${count(s.plays, "play")}`).join("; ");
  return `Receipt for ${rangeLabel}: ${list}. Total: ${count(totalPlays, "play")}, ${big === "<1" ? "less than 1" : big} ${rest}.`;
}
