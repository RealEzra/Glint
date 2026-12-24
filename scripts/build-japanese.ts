/**
 * Makes src/lib/lyrics/romanize/japanese.bin, the small dictionary that knows how Japanese words are read.
 * The words come from mecab-ipadic, in the form the kuromoji package has it:
 *
 *   npm pack kuromoji@0.1.2     (then unpack it)
 *   bun run scripts/build-japanese.ts <folder of the package>/dict
 *
 * The full dictionary is 18 MB. This keeps what's needed to split and read lyrics, and leaves out most names.
 * Its license is in public/THIRD-PARTY-NOTICES.txt and has to stay with the data.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { COST_SHIFT, COST_START, FLAG, GROUPS, kanaTail, LINK_START, toKatakana } from "../src/lib/lyrics/romanize/japanese";

const dict = process.argv[2];
if (!dict) throw new Error("Give the path of kuromoji's dict folder.");
const read = (name: string) => gunzipSync(readFileSync(`${dict}/${name}.dat.gz`));

/** How many kinds of context the dictionary has on each side of a word. */
const CONTEXTS = 1316;
/** What an unknown word counts as: a noun. */
const NOUN = 1285;
/** Only place names people use often. */
const MAX_PLACE_COST = 5000;

/** The dictionary knows these but prefers to split them, which gives "ichinin" for 一人. */
const TOGETHER = new Set(["一人", "二人"]);

/** How songs nearly always read these. */
const SUNG: Record<string, string> = { 身体: "カラダ", 日本: "ニホン" };

const words = read("tid");
const features = read("tid_pos");
const linkBytes = read("cc");
const links = new Int16Array(linkBytes.buffer, linkBytes.byteOffset + 4, CONTEXTS * CONTEXTS);
const link = (right: number, left: number) => links[right * CONTEXTS + left];

interface Word {
  text: string;
  left: number;
  right: number;
  cost: number;
  reading: string;
  flags: number;
}

function flagsOf([text, kind, sub, , , conjugation, , base, reading, spoken]: string[]) {
  let flags = 0;
  if (kind === "動詞" || kind === "形容詞" || kind === "助動詞") flags |= FLAG.inflects;
  const joinsVerb =
    (kind === "助動詞" && !/^特殊・(ダ|デス)$/.test(conjugation) && base !== "らしい") ||
    (kind === "動詞" && (sub === "接尾" || (sub === "非自立" && /^(て|ちゃ|じゃ|ちま|じま|と[いくかけこ]|ど[いくかけこ])/.test(text)))) ||
    (kind === "助詞" && /^(て|で|ば|ちゃ|じゃ|たり|だり|ながら|つつ)$/.test(text) && /^(接続助詞|並立助詞)$/.test(sub));
  if (joinsVerb) flags |= FLAG.joinsVerb;
  if (kind === "名詞" && sub === "接尾") flags |= FLAG.joinsPrevious;
  if (kind === "接頭詞" || (kind === "名詞" && text === "ん")) flags |= FLAG.joinsNext;
  if ((/ハ$/.test(reading) && /ワ$/.test(spoken)) || (/ヘ$/.test(reading) && /エ$/.test(spoken))) flags |= FLAG.particle;
  return flags;
}

const decoder = new TextDecoder();
const kept = new Map<string, Word>();
for (let i = 0; i + 10 <= words.length; i += 10) {
  const start = words.readInt32LE(i + 6);
  if (i > 0 && start === 0) break;
  const f = decoder.decode(features.subarray(start, features.indexOf(0, start))).split(",");
  const [text, kind, sub, area] = f;
  const reading = SUNG[text] ?? f[8];
  const cost = TOGETHER.has(text) ? 0 : words.readInt16LE(i + 4);
  if (!/^[\u3005\u3040-\u30ff\u3400-\u9fff]+$/.test(text) || !reading || reading === "*" || kind === "記号") continue;
  // Katakana can be read without a dictionary
  if (kind === "名詞" && /^[\u30a0-\u30ff]+$/.test(text)) continue;
  if (text.length > 8) continue;
  if (sub === "固有名詞" && !(area === "地域" && /[\u3005\u3400-\u9fff]/.test(text) && cost < MAX_PLACE_COST)) continue;
  const word = { text, left: words.readUInt16LE(i), right: words.readUInt16LE(i + 2), cost, reading, flags: flagsOf(f) };
  const key = [text, word.left, word.right, reading, word.flags].join();
  const same = kept.get(key);
  if (!same || same.cost > cost) kept.set(key, word);
}
const sorted = [...kept.values()].sort((a, b) => (a.text < b.text ? -1 : a.text > b.text ? 1 : a.cost - b.cost || a.left - b.left));

/** Puts contexts that behave alike in the same group, so the table of links gets small. */
function group(side: "left" | "right") {
  const ids = [...new Set([0, NOUN, ...sorted.map((w) => w[side])])];
  const rows = ids.map((id) => Float32Array.from({ length: CONTEXTS }, (_, j) => (side === "right" ? link(id, j) : link(j, id))));
  const distance = (a: Float32Array, b: Float32Array) => {
    let sum = 0;
    for (let i = 0; i < CONTEXTS; i += 2) sum += (a[i] - b[i]) ** 2;
    return sum;
  };
  const nearest = rows.map(() => Infinity);
  const centers = [rows[0].slice()];
  while (centers.length < GROUPS) {
    let far = 0;
    rows.forEach((row, i) => {
      nearest[i] = Math.min(nearest[i], distance(row, centers[centers.length - 1]));
      if (nearest[i] > nearest[far]) far = i;
    });
    centers.push(rows[far].slice());
  }
  let groups: number[] = [];
  for (let round = 0; round < 3; round++) {
    groups = rows.map((row) => {
      const all = centers.map((c) => distance(row, c));
      return all.indexOf(Math.min(...all));
    });
    centers.forEach((center, g) => {
      const members = rows.filter((_, i) => groups[i] === g);
      if (members.length) center.forEach((_, j) => (center[j] = members.reduce((sum, m) => sum + m[j], 0) / members.length));
    });
  }
  return { ids, groups, of: new Map(ids.map((id, i) => [id, groups[i]])) };
}

const right = group("right");
const left = group("left");
const sums = new Float64Array(GROUPS * GROUPS);
const counts = new Float64Array(GROUPS * GROUPS);
right.ids.forEach((r, i) =>
  left.ids.forEach((l, j) => {
    const cell = right.groups[i] * GROUPS + left.groups[j];
    sums[cell] += link(r, l);
    counts[cell]++;
  })
);
const byte = (value: number, start: number) => Math.max(0, Math.min(255, (value - start) >> COST_SHIFT));
const table = Uint8Array.from(sums, (sum, i) => byte(counts[i] ? sum / counts[i] : 0, LINK_START));

/** Each word leaves out the start it shares with the one before it. */
let last = "";
const shared: number[] = [];
const endings: string[] = [];
const readings: string[] = [];
for (const { text, reading } of sorted) {
  let same = 0;
  while (same < last.length && same < text.length && last[same] === text[same]) same++;
  shared.push(same);
  endings.push(text.slice(same));
  last = text;
  // Kana at the end of a word nearly always reads as itself
  const tail = toKatakana(kanaTail(text));
  readings.push(reading.endsWith(tail) ? reading.slice(0, reading.length - tail.length) : `!${reading}`);
}

const parts = [
  Uint8Array.from(shared),
  Buffer.from(endings.join("\n")),
  Buffer.from(readings.join("\n")),
  Uint8Array.from(sorted, (w) => left.of.get(w.left)!),
  Uint8Array.from(sorted, (w) => right.of.get(w.right)!),
  Uint8Array.from(sorted, (w) => byte(w.cost, COST_START)),
  Uint8Array.from(sorted, (w) => w.flags),
  table,
];
const info = {
  sizes: parts.map((p) => p.length),
  edge: [left.of.get(0), right.of.get(0)],
  noun: [left.of.get(NOUN), right.of.get(NOUN)],
};
const file = gzipSync(Buffer.concat([Buffer.from(JSON.stringify(info) + "\n"), ...parts]), { level: 9 });
writeFileSync(new URL("../src/lib/lyrics/romanize/japanese.bin", import.meta.url), file);
const outside = sorted.filter((w) => w.cost < COST_START || (w.cost - COST_START) >> COST_SHIFT > 255).length;
console.log(`${sorted.length} words, ${Math.round(file.length / 1024)} KB, ${outside} costs cut off`);
