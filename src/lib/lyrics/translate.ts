import { invoke } from "@tauri-apps/api/core";
import { isAndroidRuntime, isDemoMode, isTauriRuntime } from "@/lib/runtime";

/** Servers limit how much they take at once, often to 2,000 characters. */
const MAX_CHARS = 2000;
const MAX_LINES = 50;
const TIMEOUT_MS = 60_000;

/** Stands in for a translation server in the web demo. */
export const DEMO_TRANSLATOR = "https://demo.invalid";

/** The codes that LibreTranslate uses, which older servers know too. */
export const LANGUAGES: Record<string, string> = {
  sq: "Albanian", ar: "Arabic", az: "Azerbaijani", eu: "Basque", bn: "Bengali", bg: "Bulgarian", ca: "Catalan",
  zh: "Chinese (simplified)", zt: "Chinese (traditional)", cs: "Czech", da: "Danish", nl: "Dutch", en: "English", eo: "Esperanto",
  et: "Estonian", fi: "Finnish", fr: "French", gl: "Galician", de: "German", el: "Greek", he: "Hebrew", hi: "Hindi",
  hu: "Hungarian", id: "Indonesian", ga: "Irish", it: "Italian", ja: "Japanese", ko: "Korean", ky: "Kyrgyz", lv: "Latvian",
  lt: "Lithuanian", ms: "Malay", nb: "Norwegian", fa: "Persian", pl: "Polish", pt: "Portuguese", pb: "Portuguese (Brazil)",
  ro: "Romanian", ru: "Russian", sr: "Serbian", sk: "Slovak", sl: "Slovenian", es: "Spanish", sv: "Swedish", tl: "Tagalog",
  th: "Thai", tr: "Turkish", uk: "Ukrainian", ur: "Urdu", vi: "Vietnamese",
};

/** The language in the form that web pages use. */
export const languageTag = (code: string) => ({ zh: "zh-Hans", zt: "zh-Hant", pb: "pt-BR" })[code] ?? code;

/** The language of this device, or English. */
export function usualLanguage(locale: string): string {
  const tag = locale.toLowerCase();
  if (/^zh-(hant|tw|hk|mo)/.test(tag)) return "zt";
  if (tag === "pt-br") return "pb";
  const code = tag.split("-")[0];
  return code in LANGUAGES ? code : "en";
}

/** Whether a host is this device or on a private network. Takes hosts the way `URL` writes them. */
export function isPrivateHost(host: string): boolean {
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.startsWith("[")) return host === "[::1]" || /^\[(f[cd]..|fe[89ab].):/.test(host);
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || !parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) return false;
  const [a, b] = parts;
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

/** A name that routers and devices give out, such as `nas` or `nas.local`. The internet has no such names. */
const isHomeName = (host: string) =>
  !host.startsWith("[") && !/^[\d.]+$/.test(host) && (!host.includes(".") || /\.(local|lan|home\.arpa|internal|fritz\.box)$/.test(host));

const isAtHome = (host: string) => isPrivateHost(host) || isHomeName(host);

/** The server's address without extras, or throws an error that can be shown as it is. */
export function readServer(typed: string): string {
  let url: URL;
  try {
    const text = typed.trim();
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    // At home servers rarely have https
    if (url.href.startsWith("https:") && !/^https:/i.test(text) && isAtHome(url.hostname) && !isAndroidRuntime()) url = new URL(`http://${text}`);
  } catch {
    throw new Error("This isn't a web address.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("The address has to start with https:// or http://.");
  if (url.username || url.password || url.search || url.hash) throw new Error("Enter only the server's address. The API key has its own field.");
  if (url.protocol === "http:") {
    // For names, the desktop app also checks where they lead
    if (!isAtHome(url.hostname)) throw new Error("http:// only works for this device and your own network. Use https:// for other servers.");
    // Android blocks connections without encryption
    if (isAndroidRuntime()) throw new Error("On Android, the address has to start with https://.");
  }
  // People may copy the address of the page or of the API itself
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "").replace(/\/translate$/, "");
}

export interface Translator {
  server: string;
  apiKey: string;
  target: string;
}

export interface Answer {
  status: number;
  body: string;
}

/** Without a body this only asks for something. */
type Send = (url: string, body: string | null, signal?: AbortSignal) => Promise<Answer>;

/**
 * On desktop this goes through Rust, because the webview can block plain http addresses on the home network.
 * LibreTranslate lets web pages ask it directly, which Android and browsers do.
 */
const send: Send = async (url, body, signal) => {
  if (isDemoMode() && url.startsWith(DEMO_TRANSLATOR)) {
    if (body === null) return { status: 404, body: "" };
    const { DEMO_TRANSLATIONS } = await import("@/lib/demo/demoLibrary");
    const { q } = JSON.parse(body) as { q: string[] };
    return { status: 200, body: JSON.stringify({ translatedText: q.map((line) => DEMO_TRANSLATIONS[line] ?? line) }) };
  }
  if (isTauriRuntime() && !isAndroidRuntime()) return invoke<Answer>("translate_lyrics", { url, body });
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener("abort", stop);
  const timer = setTimeout(stop, TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...(body !== null && { method: "POST", headers: { "Content-Type": "application/json" }, body }),
      // The key and lyrics go to the server that was entered and no other
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    return { status: res.status, body: await res.text() };
  } catch {
    throw new Error("Glint couldn't reach the translation server. Check its address and that it's running.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
};

/** Splits lines so that no part is too long for a server. */
export function splitLines(lines: string[]): string[][] {
  const parts: string[][] = [];
  let chars = Infinity;
  for (const line of lines) {
    if (chars + line.length > MAX_CHARS || parts[parts.length - 1].length >= MAX_LINES) {
      parts.push([]);
      chars = 0;
    }
    parts[parts.length - 1].push(line);
    chars += line.length;
  }
  return parts;
}

function problem({ status }: Answer, said: string, target: string): Error {
  // Servers answer in their own words, such as "Invalid API key"
  const reason = said ? ` It says: ${said.slice(0, 200)}` : "";
  if (status === 403 || /api key/i.test(said)) return new Error(`The translation server didn't accept the API key.${reason}`);
  if (status === 429) return new Error("The translation server gets too many requests right now. Try again in a minute.");
  if (/not supported/i.test(said)) return new Error(`The translation server can't translate this into ${LANGUAGES[target] ?? target}.${reason}`);
  return new Error(`The translation server answered with an error (${status}).${reason}`);
}

async function translatePart(lines: string[], { server, apiKey, target }: Translator, ask: Send, signal?: AbortSignal): Promise<string[]> {
  const request = { q: lines, source: "auto", target, format: "text", ...(apiKey && { api_key: apiKey }) };
  const answer = await ask(`${server}/translate`, JSON.stringify(request), signal);
  let data: { translatedText?: unknown; error?: unknown } | null = null;
  try {
    data = JSON.parse(answer.body);
  } catch {
    // Not a translation server, or a page from something in between
  }
  if (answer.status !== 200) throw problem(answer, typeof data?.error === "string" ? data.error : "", target);
  const translated = data?.translatedText;
  if (!Array.isArray(translated) || translated.length !== lines.length || !translated.every((t) => typeof t === "string")) {
    throw new Error("The server's answer doesn't match the lyrics. Check that the address belongs to a LibreTranslate server.");
  }
  return translated as string[];
}

/** Translates each different line once. Leaves out lines that stay the same. */
export async function translateLines(lines: string[], translator: Translator, signal?: AbortSignal, ask: Send = send): Promise<[string, string][]> {
  const wanted = [...new Set(lines)].filter((l) => /\p{L}/u.test(l));
  const found: [string, string][] = [];
  for (const part of splitLines(wanted)) {
    signal?.throwIfAborted();
    const translated = await translatePart(part, translator, ask, signal);
    part.forEach((line, i) => {
      const text = translated[i].replace(/\s+/g, " ").trim();
      if (text && text.toLowerCase() !== line.trim().toLowerCase()) found.push([line, text]);
    });
  }
  return found;
}

/** Something to translate, for the languages that servers have most. */
const TEST_LINES: Record<string, string> = {
  en: "Good morning", de: "Guten Morgen", es: "Buenos días", fr: "Bonjour tout le monde", it: "Buongiorno a tutti", pt: "Bom dia",
  nl: "Goedemorgen", sv: "God morgon", pl: "Dzień dobry", tr: "Günaydın", ru: "Доброе утро", uk: "Доброго ранку", ja: "おはようございます",
  ko: "좋은 아침입니다", zh: "早上好", ar: "صباح الخير", hi: "सुप्रभात",
};

/** The languages a server has, or null when it doesn't say. */
async function installedLanguages(server: string, ask: Send): Promise<string[] | null> {
  try {
    const { status, body } = await ask(`${server}/languages`, null);
    const list: unknown = status === 200 ? JSON.parse(body) : null;
    const codes = Array.isArray(list) ? list.map((l: { code?: unknown } | null) => l?.code).filter((c) => typeof c === "string") : [];
    return codes.length ? codes : null;
  } catch {
    // The translation itself says more about what's wrong
    return null;
  }
}

/** Translates one line, to try out a server. It's in a language that the server has, because small servers have only a few. */
export async function testTranslator(translator: Translator, ask: Send = send): Promise<string> {
  const { server, target } = translator;
  const installed = await installedLanguages(server, ask);
  const has = (code: string) => !installed || installed.includes(code) || installed.includes(languageTag(code));
  if (!has(target)) {
    const names = Object.keys(LANGUAGES).filter(has).map((code) => LANGUAGES[code]);
    throw new Error(`This server can't translate into ${LANGUAGES[target] ?? target}.${names.length ? ` It has: ${names.join(", ")}.` : ""}`);
  }
  const from = Object.keys(TEST_LINES).find((code) => code !== target && has(code)) ?? "en";
  const line = TEST_LINES[from];
  const [found] = await translateLines([line], translator, undefined, ask);
  return found?.[1] ?? line;
}
