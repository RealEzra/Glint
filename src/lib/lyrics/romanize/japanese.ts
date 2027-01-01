/**
 * Japanese in Hepburn romanization. Kanji have several readings, so this finds the most likely way to split a
 * line into words, like a full text analyzer does, with a small dictionary (see scripts/build-japanese.ts).
 */

/** Bits for how a word joins the ones around it. */
export const FLAG = { inflects: 1, joinsVerb: 2, joinsPrevious: 4, joinsNext: 8, particle: 16 };
/** Kinds of context on each side of a word. */
export const GROUPS = 160;
/** Costs are saved in one byte: (cost - start) >> shift. */
export const COST_SHIFT = 6;
export const COST_START = -2048;
export const LINK_START = -8192;

const UNKNOWN_KANJI_COST = 14000;
const UNKNOWN_COST = 9000;

export const toKatakana = (text: string) => text.replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
export const kanaTail = (text: string) => /[\u3041-\u3096\u30a1-\u30fc]*$/.exec(text)![0];

export interface JapaneseDictionary {
  /** Where the entries of a word start. Entries of the same word follow each other. */
  first: Map<string, number>;
  same: Uint8Array;
  longest: number;
  readings: string[];
  left: Uint8Array;
  right: Uint8Array;
  cost: Uint8Array;
  flags: Uint8Array;
  links: Uint8Array;
  edge: [number, number];
  noun: [number, number];
}

/** Reads the unpacked data file. */
export function readDictionary(bytes: Uint8Array): JapaneseDictionary {
  const decoder = new TextDecoder();
  let at = bytes.indexOf(10) + 1;
  const info = JSON.parse(decoder.decode(bytes.subarray(0, at))) as { sizes: number[]; edge: [number, number]; noun: [number, number] };
  const [shared, endings, readings, left, right, cost, flags, links] = info.sizes.map((size) => bytes.subarray(at, (at += size)));

  const first = new Map<string, number>();
  const same = new Uint8Array(shared.length);
  const words = decoder.decode(endings).split("\n");
  const kana = decoder.decode(readings).split("\n");
  let word = "";
  let start = 0;
  let longest = 0;
  for (let i = 0; i < words.length; i++) {
    const next = word.slice(0, shared[i]) + words[i];
    if (next !== word) {
      word = next;
      start = i;
      first.set(word, i);
      longest = Math.max(longest, word.length);
    }
    same[start]++;
    kana[i] = kana[i][0] === "!" ? kana[i].slice(1) : kana[i] + toKatakana(kanaTail(word));
  }
  return { first, same, longest, readings: kana, left, right, cost, flags, links, edge: info.edge, noun: info.noun };
}

export interface Token {
  /** As it stands in the lyrics. */
  text: string;
  reading: string;
  flags: number;
}

interface Step extends Token {
  right: number;
  total: number;
  before: Step | null;
}

const isKatakana = (c: string) => /[\u30a1-\u30fc]/.test(c);
const isHiragana = (c: string) => /[\u3041-\u309f]/.test(c);

/** Splits text of only kana and kanji into words, choosing the cheapest way through. */
export function splitWords(dict: JapaneseDictionary, text: string): Token[] {
  const steps: Step[][] = Array.from({ length: text.length + 1 }, () => []);
  steps[0].push({ text: "", reading: "", flags: 0, right: dict.edge[1], total: 0, before: null });

  const cheapest = (from: Step[], left: number) => {
    let best = from[0];
    let total = Infinity;
    for (const step of from) {
      const next = step.total + (dict.links[step.right * GROUPS + left] << COST_SHIFT) + LINK_START;
      if (next < total) {
        total = next;
        best = step;
      }
    }
    return { best, total };
  };

  for (let i = 0; i < text.length; i++) {
    if (steps[i].length === 0) continue;
    const add = (length: number, left: number, right: number, cost: number, reading: string, flags: number) => {
      const { best, total } = cheapest(steps[i], left);
      steps[i + length].push({ text: text.slice(i, i + length), reading, flags, right, total: total + cost, before: best });
    };

    let known = false;
    for (let length = 1; length <= dict.longest && i + length <= text.length; length++) {
      const start = dict.first.get(text.slice(i, i + length));
      if (start === undefined) continue;
      known = true;
      for (let e = start; e < start + dict.same[start]; e++) {
        add(length, dict.left[e], dict.right[e], (dict.cost[e] << COST_SHIFT) + COST_START, dict.readings[e], dict.flags[e]);
      }
    }

    // Katakana is often a name or a foreign word that no dictionary has
    const kana = isKatakana(text[i]) ? isKatakana : isHiragana(text[i]) ? isHiragana : null;
    if (!known || kana === isKatakana) {
      let end = i + 1;
      while (kana && end < text.length && kana(text[end])) end++;
      add(end - i, dict.noun[0], dict.noun[1], kana ? UNKNOWN_COST : UNKNOWN_KANJI_COST, toKatakana(text.slice(i, end)), 0);
    }
  }

  const words: Token[] = [];
  let step: Step | null = cheapest(steps[text.length], dict.edge[0]).best;
  for (; step?.before; step = step.before) words.unshift({ text: step.text, reading: step.reading, flags: step.flags });
  return words;
}

const SYLLABLES: Record<string, string> = {};
const row = (kana: string, latin: string) => latin.split(" ").forEach((l, i) => (SYLLABLES[kana.split(" ")[i]] = l));
row("ア イ ウ エ オ カ キ ク ケ コ サ シ ス セ ソ タ チ ツ テ ト ナ ニ ヌ ネ ノ", "a i u e o ka ki ku ke ko sa shi su se so ta chi tsu te to na ni nu ne no");
row("ハ ヒ フ ヘ ホ マ ミ ム メ モ ヤ ユ ヨ ラ リ ル レ ロ ワ ヰ ヱ ヲ ン ヴ", "ha hi fu he ho ma mi mu me mo ya yu yo ra ri ru re ro wa i e o n vu");
row("ガ ギ グ ゲ ゴ ザ ジ ズ ゼ ゾ ダ ヂ ヅ デ ド バ ビ ブ ベ ボ パ ピ プ ペ ポ", "ga gi gu ge go za ji zu ze zo da ji zu de do ba bi bu be bo pa pi pu pe po");
row("ァ ィ ゥ ェ ォ ャ ュ ョ ヮ ヵ ヶ", "a i u e o ya yu yo wa ka ke");
row("ファ フィ フェ フォ フュ ヴァ ヴィ ヴェ ヴォ ウィ ウェ ウォ ティ ディ トゥ ドゥ デュ テュ", "fa fi fe fo fyu va vi ve vo wi we wo ti di tu du dyu tyu");
row("シェ ジェ チェ ツァ ツィ ツェ ツォ イェ クァ クィ クェ クォ グァ", "she je che tsa tsi tse tso ye kwa kwi kwe kwo gwa");
for (const [i, base] of [..."キギニヒビピミリ"].entries()) {
  const start = ["ky", "gy", "ny", "hy", "by", "py", "my", "ry"][i];
  row(`${base}ャ ${base}ュ ${base}ョ ${base}ェ`, `${start}a ${start}u ${start}o ${start}e`);
}
for (const [base, start] of [["シ", "sh"], ["ジ", "j"], ["チ", "ch"], ["ヂ", "j"]]) row(`${base}ャ ${base}ュ ${base}ョ`, `${start}a ${start}u ${start}o`);

/** Katakana to Latin letters, one sound after another. */
export function kanaToLatin(kana: string) {
  let out = "";
  let doubles = false;
  for (let i = 0; i < kana.length; i++) {
    if (kana[i] === "ッ") {
      doubles = true;
      continue;
    }
    if (kana[i] === "ー") {
      out += /[aeiou]$/.exec(out)?.[0] ?? "";
      continue;
    }
    const pair = SYLLABLES[kana.slice(i, i + 2)];
    const sound = pair ?? SYLLABLES[kana[i]] ?? kana[i];
    if (pair) i++;
    // An n before a vowel would read as one syllable with it
    if (kana[i - (pair ? 2 : 1)] === "ン" && /^[aiueoy]/.test(sound)) out += "'";
    if (doubles && /^[b-df-hj-np-tv-z]/.test(sound)) out += sound.startsWith("ch") ? "t" : sound[0];
    doubles = false;
    out += sound;
  }
  return out;
}

export function joinWords(words: Token[]) {
  // Joined as kana first, since a small ッ or ン at the end of one word changes how the next one starts
  const groups: string[] = [];
  let before = 0;
  for (const { reading, flags } of words) {
    const joins =
      groups.length > 0 &&
      (flags & FLAG.joinsPrevious || (flags & FLAG.joinsVerb && before & FLAG.inflects) || before & FLAG.joinsNext || /ッ$/.test(groups[groups.length - 1]));
    const kana = flags & FLAG.particle ? reading.replace(/ハ$/, "ワ").replace(/ヘ$/, "エ") : reading;
    if (joins) groups[groups.length - 1] += kana;
    else groups.push(kana);
    before = flags;
  }
  return groups.map(kanaToLatin).filter(Boolean).join(" ");
}

export const romanizeJapanese = (dict: JapaneseDictionary, text: string) => joinWords(splitWords(dict, text));
