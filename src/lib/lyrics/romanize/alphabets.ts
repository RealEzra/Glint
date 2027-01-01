/** Alphabets that turn into Latin letters one by one. */

const table = (from: string, to: string) => {
  const latin = to.split(" ");
  return Object.fromEntries([...from].map((letter, i) => [letter, latin[i] === "_" ? "" : latin[i]]));
};

const CYRILLIC = table(
  "абвгдеёжзийклмнопрстуфхцчшщъыьэюяіїєґўђћљњјџѓќѕ",
  "a b v g d e yo zh z i y k l m n o p r s t u f kh ts ch sh shch _ y _ e yu ya i yi ye g w đ ć lj nj j dž gj kj dz"
);
const UKRAINIAN = { ...CYRILLIC, ...table("гиеьє", "h y e _ ye") };
const BELARUSIAN = { ...CYRILLIC, г: "h" };
const BULGARIAN = { ...CYRILLIC, ...table("щъ", "sht a") };
const SOUTH_SLAVIC = { ...CYRILLIC, ...table("жчшхц", "ž č š h c") };

const VOWEL_BEFORE = /[аеёиоуыэюяіїєъьў]/;

function keepCase(letter: string, latin: string, next: string | undefined) {
  if (letter === letter.toLowerCase() || !latin) return latin;
  const allCaps = next !== undefined && next !== next.toLowerCase();
  return allCaps ? latin.toUpperCase() : latin[0].toUpperCase() + latin.slice(1);
}

/** `song` is all of the lyrics, since one line may not show which language it is. */
export function romanizeCyrillic(text: string, song = text) {
  const all = song.toLowerCase();
  const letters: Record<string, string> = /ў/.test(all) ? BELARUSIAN
    : /[їєґ]/.test(all) || (/і/.test(all) && !/[ыэё]/.test(all)) ? UKRAINIAN
    : /[ђћљњјџѓќѕ]/.test(all) ? SOUTH_SLAVIC
    : /ъ[бвгджзклмнпрстфхцчшщ]/.test(all) && !/[ыэё]/.test(all) ? BULGARIAN
    : CYRILLIC;
  // Russian and Belarusian say "ye" at the start of a word and after a vowel
  const softens = letters === CYRILLIC || letters === BELARUSIAN;
  return text.replace(/[\u0400-\u045f\u0490\u0491]/g, (c, at: number) => {
    const low = c.toLowerCase();
    let latin = letters[low];
    if (latin === undefined) return c;
    const before = text[at - 1]?.toLowerCase() ?? "";
    if (low === "е" && softens && (!/[\u0400-\u045f]/.test(before) || VOWEL_BEFORE.test(before))) latin = "ye";
    return keepCase(c, latin, text[at + 1]);
  });
}

const GREEK = table("αβγδεζηθικλμνξοπρσςτυφχψω", "a v g d e z i th i k l m n x o p r s s t y f ch ps o");

export function romanizeGreek(text: string) {
  // Accents only show which vowel is stressed, but two dots keep vowels apart
  const plain = text.normalize("NFD").replace(/[\u0300\u0301\u0342\u0313\u0314\u0345]/g, "");
  return plain
    .replace(/([αεηΑΕΗ])([υΥ])(?!\u0308)(?=(.?))/g, (_, first: string, second: string, next: string) =>
      first + keepCase(second, /[αεηιουωβγδζλμνρ]/i.test(next) && next ? "v" : "f", undefined))
    .replace(/([οΟ])([υΥ])(?!\u0308)/g, (_, o: string, u: string) => o + (u === "Υ" ? "U" : "u"))
    .replace(/(?<![\u0370-\u03ff])[μΜ][πΠ]/g, (c) => (c[0] === "Μ" ? "B" : "b"))
    .replace(/[γΓ](?=[γξχΓΞΧ])/g, (c) => (c === "Γ" ? "N" : "n"))
    .replace(/[\u0391-\u03c9]/g, (c, at: number, all: string) => keepCase(c, GREEK[c.toLowerCase()] ?? c, all[at + 1]))
    .replace(/\u0308/g, "")
    .normalize("NFC");
}
