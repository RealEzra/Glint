import { expect, test } from "bun:test";
import { fitLines, layOutReceipt, type Mark, type ReceiptData, receiptText } from "../src/lib/history/receipt";

type Text = Extract<Mark, { kind: "text" }>;
/** Every character is as wide as a wide one, so the real text is never wider. */
const measure = (text: string, size: number) => Array.from(text.replace(/[\u2068\u2069]/g, "")).length * size * 0.6;
const fits = (most: number) => (line: string) => line.length <= most;
const plain = (text: string) => text.replace(/[\u2068\u2069]/g, "");
const amount = (text: string) => Math.round(Number(plain(text).replace(/[^\d]/g, "")));

const song = (name: string, plays = 3, ms = 612_345, artist = "Ada") => ({ name, artist, plays, ms });
const data = (x: Partial<ReceiptData> = {}): ReceiptData => ({
  rangeLabel: "This year", at: new Date(2026, 11, 31, 12).getTime(), songs: [song("One"), song("Two", 2, 400_100)],
  totalMs: 3_000_777, totalPlays: 40, uniqueSongs: 12, uniqueArtists: 5, ...x,
});
const texts = (d: ReceiptData) => layOutReceipt(d, measure).marks.filter((m): m is Text => m.kind === "text");

test("text breaks at spaces, or anywhere when it has none, and ends in dots", () => {
  expect(fitLines("a short song", 2, fits(20))).toEqual(["a short song"]);
  expect(fitLines("one two  three four", 2, fits(10))).toEqual(["one two", "three four"]);
  expect(fitLines("one two three four five", 2, fits(10))).toEqual(["one two", "three fou…"]);
  expect(fitLines("夜に駆ける長い歌", 2, fits(4))).toEqual(["夜に駆け", "る長い歌"]);
  expect(fitLines("", 2, fits(4))).toEqual([]);
  expect(fitLines("wide", 2, () => false)).toEqual(["w", "…"]); // ends even when nothing fits
});

test("emoji, flags and accents stay whole", () => {
  const family = "👩‍👩‍👧‍👦";
  expect(fitLines(`${family}${family}`, 1, fits(family.length + 1))).toEqual([`${family}…`]);
  expect(fitLines("🇯🇵🇸🇪", 1, fits(6))).toEqual(["🇯🇵…"]);
  expect(fitLines("e\u0301e\u0301", 1, fits(3))).toEqual(["e\u0301…"]);
});

test("nothing leaves the paper or runs into the price", () => {
  const long = ["夜に駆ける".repeat(20), "أغنية طويلة جدا ".repeat(12), "Supercalifragilistic".repeat(9), "👩‍👩‍👧‍👦".repeat(40), "a b c ".repeat(60)];
  const d = data({ rangeLabel: "September 28, 2025 – December 31, 2026 ".repeat(3), songs: long.map((name) => song(name, 123_456, 9e9, name)), totalMs: 9e10, totalPlays: 9_999_999 });
  const all = texts(d);
  const box = (m: Text) => {
    const width = measure(m.text, m.size);
    const left = m.align === "left" ? m.x : m.align === "right" ? m.x - width : m.x - width / 2;
    return { left, right: left + width };
  };
  for (const m of all) {
    expect(box(m).left).toBeGreaterThanOrEqual(200);
    expect(box(m).right).toBeLessThanOrEqual(880);
  }
  for (const a of all) {
    for (const b of all) if (a !== b && a.y === b.y && a.x < b.x) expect(box(a).right).toBeLessThan(box(b).left);
  }
  expect(new Set(all.map((m) => `${m.x} ${m.y}`)).size).toBe(all.length);
});

test("the prices add up to the total", () => {
  const all = texts(data());
  const at = all.findIndex((m) => plain(m.text) === "TOTAL");
  const prices = all.filter((m) => m.align === "right" && m.size === 28 && m.weight === 600).map((m) => amount(m.text));
  expect(prices).toHaveLength(3); // two songs and the others
  expect(all.map((m) => plain(m.text))).toContain("10 more songs");
  const total = all.find((m) => m.y === all[at].y && m.align === "right")!;
  expect(prices.reduce((a, b) => a + b)).toBe(amount(total.text));
  expect(Math.abs(amount(total.text) - 5001)).toBeLessThan(4); // 50.01 minutes, and each price is rounded
  expect(texts(data({ uniqueSongs: 2 })).some((m) => m.text.includes("more song"))).toBe(false);
});

test("the paper grows with its songs, and looks the same each time", () => {
  const tall = layOutReceipt(data({ songs: Array.from({ length: 10 }, (_, i) => song(`Song ${i}`)) }), measure);
  const short = layOutReceipt(data({ songs: [song("One")] }), measure);
  expect(short.height).toBe(1350);
  expect(tall.height).toBeGreaterThan(1350);
  expect(Math.max(...tall.marks.map((m) => m.y))).toBeLessThan(tall.height - 100);
  const bars = (d: ReceiptData) => layOutReceipt(d, measure).marks.filter((m) => m.kind === "bar");
  expect(bars(data())).toEqual(bars(data()));
  expect(bars(data())).not.toEqual(bars(data({ totalMs: 5 })));
});

test("it can be read aloud", () => {
  expect(receiptText(data())).toBe("Receipt for This year: One by Ada, 3 plays; Two by Ada, 2 plays. Total: 40 plays, 50 minutes of music.");
});
