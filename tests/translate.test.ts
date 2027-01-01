import { expect, test } from "bun:test";
import { type Answer, isPrivateHost, readServer, splitLines, testTranslator, translateLines, usualLanguage } from "../src/lib/lyrics/translate";
import { forgetModules } from "./freshModules";

test("http is only for this device and private networks", () => {
  expect(readServer(" translate.example.com/ ")).toBe("https://translate.example.com");
  expect(readServer("https://example.com/lt/translate")).toBe("https://example.com/lt");
  expect(readServer("http://localhost:5000")).toBe("http://localhost:5000");
  expect(readServer("http://192.168.1.4:5000/")).toBe("http://192.168.1.4:5000");
  expect(readServer("http://[::1]:5000")).toBe("http://[::1]:5000");
  expect(readServer("192.168.1.4:5000")).toBe("http://192.168.1.4:5000");
  expect(readServer("http://libretranslate.local:5000")).toBe("http://libretranslate.local:5000");
  expect(readServer("nas:5000")).toBe("http://nas:5000");
  for (const url of ["http://example.com", "http://8.8.8.8", "http://192.168.1.4.example.com", "http://[2001:db8::1]", "http://notlocal.com", "http://local.example.com"]) {
    expect(() => readServer(url)).toThrow("https://");
  }
  for (const url of ["ftp://localhost", "https://me:secret@example.com", "https://example.com/?api_key=x", "", "https://"]) {
    expect(() => readServer(url)).toThrow();
  }
  expect(isPrivateHost("172.16.0.1")).toBe(true);
  expect(isPrivateHost("172.32.0.1")).toBe(false);
  expect(isPrivateHost("[fd12::1]")).toBe(true);
  expect(isPrivateHost("fd12.example.com")).toBe(false);
});

const translator = { server: "https://t.example", apiKey: "", target: "en" };
const ok = (translatedText: unknown): Answer => ({ status: 200, body: JSON.stringify({ translatedText }) });

test("sends each line once and leaves out what stays the same", async () => {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const found = await translateLines(["Hallo", "", "♪", "Hallo", "OK", "Welt"], { ...translator, apiKey: "k" }, undefined, async (url, body) => {
    sent.push({ url, body: JSON.parse(body) });
    return ok(["Hello", "ok", " the\nworld "]);
  });
  expect(sent).toEqual([{ url: "https://t.example/translate", body: { q: ["Hallo", "OK", "Welt"], source: "auto", target: "en", format: "text", api_key: "k" } }]);
  expect(found).toEqual([["Hallo", "Hello"], ["Welt", "the world"]]);
});

test("long songs go out in parts with every line in order", () => {
  const lines = Array.from({ length: 120 }, (_, i) => `${i} ${"x".repeat(60)}`);
  const parts = splitLines(lines);
  expect(parts.flat()).toEqual(lines);
  expect(parts.length).toBeGreaterThan(1);
  for (const part of parts) expect(part.join("").length).toBeLessThanOrEqual(2000);
  // One endless line still goes out
  expect(splitLines(["y".repeat(5000), "z"])).toHaveLength(2);
  expect(splitLines([])).toEqual([]);
});

test("says what's wrong, without the key", async () => {
  const fail = (answer: Answer) => translateLines(["Hallo"], { ...translator, apiKey: "secret" }, undefined, async () => answer).catch((e) => String(e.message));
  expect(await fail({ status: 403, body: '{"error":"Invalid API key"}' })).toContain("Invalid API key");
  expect(await fail({ status: 429, body: "slow down" })).toContain("too many requests");
  expect(await fail({ status: 400, body: '{"error":"xx is not supported"}' })).toContain("English");
  expect(await fail({ status: 502, body: "<html>" })).toContain("502");
  for (const answer of [ok(["a", "b"]), ok("Hello"), { status: 200, body: "<html>" }]) expect(await fail(answer)).toContain("doesn't match");
  expect(await fail({ status: 500, body: "{}" })).not.toContain("secret");
});

test("starts with this device's language", () => {
  expect(["de-AT", "pt-BR", "zh-TW", "zh-CN", "tlh"].map(usualLanguage)).toEqual(["de", "pb", "zt", "zh", "en"]);
});

test("an open mini widget follows the setting", async () => {
  const before = { window: globalThis.window, localStorage: globalThis.localStorage };
  const page = new EventTarget();
  let saved: string | null = null;
  forgetModules();
  Object.assign(globalThis, { window: page, localStorage: { getItem: () => saved, setItem: () => {} } });
  try {
    const { useTranslationStore } = await import("../src/store/translationStore");
    const tell = (key: string) => page.dispatchEvent(Object.assign(new Event("storage"), { key }));
    saved = JSON.stringify({ on: true, server: "https://t.example", apiKey: "k", target: "nl" });
    tell("something else");
    expect(useTranslationStore.getState().on).toBe(false);
    tell("glint_lyrics_translation");
    expect(useTranslationStore.getState()).toMatchObject({ on: true, server: "https://t.example", apiKey: "k", target: "nl" });
  } finally {
    Object.assign(globalThis, before);
    forgetModules();
  }
});

/** A LibreTranslate server that only has some languages. */
const small = (codes: string[] | null, sent: string[] = []) => async (url: string, body: string | null): Promise<Answer> => {
  if (url.endsWith("/languages")) {
    expect(body).toBeNull();
    return codes ? { status: 200, body: JSON.stringify(codes.map((code) => ({ code, name: code, targets: codes }))) } : { status: 404, body: "" };
  }
  const { q } = JSON.parse(body!) as { q: string[] };
  sent.push(...q);
  return ok(q.map((line) => `translated ${line}`));
};

test("tries out a server with a line in a language it has", async () => {
  const sent: string[] = [];
  expect(await testTranslator(translator, small(["en", "ja"], sent))).toBe("translated おはようございます");
  expect(await testTranslator({ ...translator, target: "ja" }, small(["en", "ja"], sent))).toBe("translated Good morning");
  // Newer servers have other codes for a few languages
  expect(await testTranslator({ ...translator, target: "zh" }, small(["en", "zh-Hans"], sent))).toBe("translated Good morning");
  // One that doesn't list its languages
  await testTranslator(translator, small(null, sent));
  expect(sent).toEqual(["おはようございます", "Good morning", "Good morning", "Guten Morgen"]);
  expect(await testTranslator({ ...translator, target: "fr" }, small(["en", "ja"])).catch((e) => String(e.message))).toContain("French. It has: English, Japanese.");
});
