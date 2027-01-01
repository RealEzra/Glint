/** Korean in Revised Romanization, written the way it's said: 독립 is "dongnip", not "dokrip". */

const INITIALS = "g kk n d tt r m b pp s ss _ j jj ch k t p h".split(" ").map((s) => (s === "_" ? "" : s));
const VOWELS = "a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i".split(" ");
/** What a syllable ends with: letters that stay, and the one that moves on when the next syllable starts with a vowel. */
const FINALS = "_ ㄱ ㄲ ㄱㅅ ㄴ ㄴㅈ ㄴㅎ ㄷ ㄹ ㄹㄱ ㄹㅁ ㄹㅂ ㄹㅅ ㄹㅌ ㄹㅍ ㄹㅎ ㅁ ㅂ ㅂㅅ ㅅ ㅆ ㅇ ㅈ ㅊ ㅋ ㅌ ㅍ ㅎ".split(" ");

const START: Record<string, string> = {
  ㄱ: "g", ㄲ: "kk", ㄴ: "n", ㄷ: "d", ㄹ: "r", ㅁ: "m", ㅂ: "b", ㅅ: "s", ㅆ: "ss", ㅈ: "j", ㅊ: "ch", ㅋ: "k", ㅌ: "t", ㅍ: "p", ㅎ: "",
};
const END: Record<string, string> = {
  _: "", ㄱ: "k", ㄲ: "k", ㄱㅅ: "k", ㄴ: "n", ㄴㅈ: "n", ㄴㅎ: "n", ㄷ: "t", ㄹ: "l", ㄹㄱ: "k", ㄹㅁ: "m", ㄹㅂ: "l", ㄹㅅ: "l", ㄹㅌ: "l",
  ㄹㅍ: "p", ㄹㅎ: "l", ㅁ: "m", ㅂ: "p", ㅂㅅ: "p", ㅅ: "t", ㅆ: "t", ㅇ: "ng", ㅈ: "t", ㅊ: "t", ㅋ: "k", ㅌ: "t", ㅍ: "p", ㅎ: "t",
};
/** Single letters, as in ㅋㅋㅋ. */
const LETTERS: Record<string, string> = {
  ...START, ㅎ: "h", ㅇ: "", ㄸ: "tt", ㅃ: "pp", ㅉ: "jj",
  ...Object.fromEntries(VOWELS.map((v, i) => [String.fromCharCode(0x314f + i), v])),
};

/** How the end of one syllable and the start of the next sound together. */
function meet(final: string, start: string, vowel: string): [end: string, start: string] {
  const last = final[final.length - 1];
  const rest = final.length > 1 ? END[final[0]] : "";
  const beforeI = vowel === "i" || vowel === "yeo";

  if (start === "") {
    if (final === "_") return ["", ""];
    if (final === "ㅇ") return ["ng", ""];
    if (beforeI && last === "ㄷ") return [rest, "j"];
    if (beforeI && last === "ㅌ") return [rest, "ch"];
    // An ㅎ is silent here, so the letter before it moves on instead
    if (last === "ㅎ") return ["", final.length > 1 ? START[final[0]] : ""];
    return [rest, START[last]];
  }

  if (last === "ㅎ") {
    const strong = ({ g: "k", d: "t", j: "ch" } as Record<string, string>)[start];
    if (strong) return [rest, strong];
    if (start === "n") return [rest || "n", rest === "l" ? "l" : "n"];
    if (final === "ㅎ" && start === "s") return ["", "s"];
  }

  if (start === "h") {
    if (last === "ㅈ") return [rest, "ch"];
    if (END[final] === "t") return ["", beforeI && last !== "ㅅ" ? "ch" : "t"];
  }

  let end = final === "ㄹㄱ" && start === "g" ? "l" : END[final];
  if (start === "r") {
    if (end === "n" || end === "l") return ["l", "l"];
    if (end !== "") start = "n";
  }
  if (start === "n" || start === "m") {
    if (end === "l" && start === "n") return ["l", "l"];
    end = ({ k: "ng", t: "n", p: "m" } as Record<string, string>)[end] ?? end;
  }
  return [end, start];
}

export function romanizeKorean(text: string) {
  return text.replace(/[가-힣]+/g, (word) => {
    const parts = [...word].map((c) => {
      const code = c.charCodeAt(0) - 0xac00;
      return { start: INITIALS[Math.floor(code / 588)], vowel: VOWELS[Math.floor((code % 588) / 28)], final: FINALS[code % 28] };
    });
    let out = parts[0].start;
    parts.forEach(({ vowel, final }, i) => {
      const next = parts[i + 1];
      const [end, start] = next ? meet(final, next.start, next.vowel) : [END[final], ""];
      out += vowel + end + start;
    });
    return out;
  }).replace(/[ㄱ-ㅣ]/g, (c) => LETTERS[c] ?? c);
}
