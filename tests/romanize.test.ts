import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { pinyin } from "pinyin-pro";
import { canRomanize, hanLanguage, romanizeLine } from "@/lib/lyrics/romanize";
import { romanizeCyrillic, romanizeGreek } from "@/lib/lyrics/romanize/alphabets";
import { kanaToLatin, readDictionary, romanizeJapanese } from "@/lib/lyrics/romanize/japanese";
import { romanizeKorean } from "@/lib/lyrics/romanize/korean";

const file = readFileSync(new URL("../src/lib/lyrics/romanize/japanese.bin", import.meta.url));
const japanese = readDictionary(new Uint8Array(gunzipSync(file)));
const chinese = (text: string) => pinyin(text, { traditional: true });
const line = (text: string, song = text) => romanizeLine(text, song, { japanese, chinese });

const each = (read: (text: string) => string | null, pairs: Record<string, string>) => {
  for (const [text, latin] of Object.entries(pairs)) expect([text, read(text)]).toEqual([text, latin]);
};

test("Korean is written the way it's said", () => {
  each(romanizeKorean, {
    사랑해: "saranghae", 한국어: "hangugeo", 신라: "silla", 같이: "gachi", 좋아: "joa", 있어: "isseo", 않아: "ana",
    왕십리: "wangsimni", 독립: "dongnip", 없는: "eomneun", 읽어: "ilgeo", 감사합니다: "gamsahamnida", 못해: "motae",
    해돋이: "haedoji", 설날: "seollal", 좋고: "joko", 않는: "anneun", 많다: "manta", 좋습니다: "joseumnida", 읽고: "ilgo",
    붙여: "buchyeo", 앉아: "anja", 별: "byeol", 꽃잎: "kkochip", 괜찮아: "gwaenchana", 잃는: "illeun", 심리: "simni",
    "사랑 노래": "sarang norae", ㅋㅋ: "kk", ㅠ: "yu",
  });
});

test("Japanese kanji are read by the words they're in", () => {
  each((t) => romanizeJapanese(japanese, t), {
    君の名前を呼ぶ: "kimi no namae o yobu",
    夜空に星が流れる: "yozora ni hoshi ga nagareru",
    もう二度と会えないと分かっていたのに: "mou nidoto aenai to wakatte ita noni",
    僕は君のことが好きなんだ: "boku wa kimi no koto ga suki na nda",
    一人ぼっちの夜: "hitoribotchi no yoru",
    二人で一つになれたら: "futari de hitotsu ni naretara",
    知らなくちゃ: "shiranakucha",
    愛してる: "aishiteru",
    こんにちは: "konnichiwa",
    君へ: "kimi e",
    母は強い: "haha wa tsuyoi",
    飲んだ: "nonda",
    身体が熱い: "karada ga atsui",
    何処までも続く道の上で: "doko made mo tsuzuku michi no ue de",
  });
});

test("kana follow Hepburn", () => {
  each(kanaToLatin, {
    キョウ: "kyou", マッチャ: "matcha", ザッシ: "zasshi", コンヤ: "kon'ya", シンブン: "shinbun", コーヒー: "koohii",
    ファンタジー: "fantajii", チェック: "chekku", ツヅク: "tsuzuku", アッ: "a", ジャンプ: "janpu", パーティー: "paatii",
  });
});

test("Cyrillic depends on the language of the song", () => {
  each(romanizeCyrillic, {
    "Я тебя люблю": "Ya tebya lyublyu", "Ещё не вечер": "Yeshchyo ne vecher", "моё сердце": "moyo serdtse", ЖИЗНЬ: "ZHIZN",
    "Ой у лузі червона калина": "Oy u luzi chervona kalyna", "її голос": "yiyi holos", "љубав и ђаво": "ljubav i đavo",
    "Къде си": "Kade si",
  });
  expect(romanizeCyrillic("голос", "голос її")).toBe("holos");
});

test("Greek", () => {
  each(romanizeGreek, {
    "Σ'αγαπώ": "S'agapo", ευχαριστώ: "efcharisto", αύριο: "avrio", ουρανός: "ouranos", μπορώ: "boro", άγγελος: "angelos", θάλασσα: "thalassa",
  });
});

test("Chinese characters follow the language of the song", () => {
  expect(hanLanguage("月亮代表我的心")).toBe("zh");
  expect(hanLanguage("君の名前")).toBe("ja");
  expect(hanLanguage("사랑해요 永遠")).toBe("ko");
  expect(hanLanguage("Hello")).toBeNull();
  // One Japanese word doesn't make a Chinese song Japanese
  expect(hanLanguage("月亮代表我的心你問我愛你有多深我愛你有幾分你去想一想の")).toBe("zh");

  expect(line("月亮代表我的心")).toBe("yuè liàng dài biǎo wǒ de xīn");
  expect(line("你問我愛你有多深")).toBe("nǐ wèn wǒ ài nǐ yǒu duō shēn");
  expect(line("永遠", "君と永遠に\n永遠")).toBe("eien");
  expect(line("永遠", "사랑해요 사랑해요\n永遠")).toBeNull();
});

test("mixed lines keep their Latin words and punctuation", () => {
  expect(line("Baby 사랑해, you know")).toBe("Baby saranghae, you know");
  expect(line("「さよなら」、世界！")).toBe("“sayonara”, sekai!");
  expect(line("I love you 君だけを")).toBe("I love you kimi dake o");
  expect(line("ｱｲｼﾃﾙ")).toBe("aishiteru");
  expect(line("Hello, world")).toBeNull();
  expect(line("♪")).toBeNull();
  expect(canRomanize("Déjà vu ♪ …")).toBe(false);
});
