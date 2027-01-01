import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { buildLooksPage, readGallery } from "../scripts/looks-page";
import { codeInAddress, LOOK_USUAL, type Look, lookCode, lookFile, lookFrom, lookLink, lookPrefs, mergeLooks, parseLook, readSavedLooks, sameLook } from "../src/lib/looks";
import { readVisualizer } from "../src/lib/visualizerFile";

const folder = new URL("../site/looks/", import.meta.url);
const files = readdirSync(folder).filter((f) => f.endsWith(".json"));
const base = { app: "glint", type: "look", version: 1, name: "Test" };
const parse = (v: object) => parseLook(JSON.stringify({ ...base, ...v }));

test("there are looks in the gallery, each with a screenshot", () => {
  expect(files.length).toBeGreaterThanOrEqual(6);
  for (const file of files) expect(existsSync(new URL(file.replace(".json", ".webp"), folder)), `${file} needs a screenshot`).toBe(true);
});

for (const file of files) {
  test(`gallery: ${file} has only what a look can have`, () => {
    expect(file).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*\.json$/);
    const raw = readFileSync(new URL(file, folder), "utf8");
    const look = parseLook(raw);
    // The same as Glint would write it, so nothing was changed, left out or added
    expect(JSON.parse(raw)).toEqual(JSON.parse(lookFile(look)));
    expect(look.author, "needs an author").toBeTruthy();
    expect(lookCode(look).length).toBeLessThan(6000);
  });
}

test("a look stays the same as a file, a code and a link", () => {
  const look = parse({ name: "Où 音楽", author: "Zoë", settings: { uiStyle: "hifi", backgroundEffect: "custom", eqBarCount: 48 }, visualizer: { name: "V", layers: [{ type: "orb" }] } });
  for (const text of [lookFile(look), lookCode(look), lookLink(look), `\uFEFF${lookFile(look)}\n`, ` ${lookLink(look).replace(/(.{60})/g, "$1\n")} `]) expect(parseLook(text)).toEqual(look);
  expect(codeInAddress(lookLink(look))).toBe(lookCode(look));
  // Everything is after the #, so the server never gets it
  expect(new URL(lookLink(look)).search).toBe("");
  expect(new URL(lookLink(look)).pathname).toBe("/looks");
});

test("only known values get through, and numbers stay in range", () => {
  const { settings } = parse({
    settings: {
      uiStyle: "constructor", theme: ["dark"], coverShape: "url(https://example.com/x)", dynamicColors: "yes", eqBarCount: 1e308,
      customTheme: { enabled: true, accentHex: "red;} body{display:none", surfaceHex: "#ABCDEF", radiusPx: -5, panelOpacity: null, extra: 1 },
      visualizerOptions: { speed: 99, density: "2", customColors: ["#ffffff", "javascript:alert(1)"], colorMode: "toString" },
      soloistApiKey: "secret", obsLayout: "ticker", lyricsOffsetMs: 900,
    },
  });
  expect(Object.keys(settings)).toEqual(Object.keys(LOOK_USUAL));
  expect(settings).toMatchObject({ uiStyle: "material", theme: "dark", coverShape: "rounded", dynamicColors: true, eqBarCount: 64 });
  expect(settings.customTheme).toEqual({ enabled: true, accentHex: "#1db954", surfaceHex: "#abcdef", radiusPx: 0, panelOpacity: 0.72, borderWidthPx: 1 });
  expect(settings.visualizerOptions).toMatchObject({ speed: 2.4, density: 1, colorMode: "album", customColors: ["#ffffff", "#8b5cf6", "#0ea5e9"] });
});

test("names are one plain line", () => {
  expect(parse({ name: "  a\n\u202Eb\u0000\u200Bc  " }).name).toBe("a b c");
  expect(parse({ name: "😀".repeat(100) }).name).toBe("😀".repeat(40));
  expect(parse({ name: { toString: "x" }, author: 5 })).toMatchObject({ name: "Shared look" });
});

test("prototypes can't be changed", () => {
  const bad = `{"app":"glint","type":"look","version":1,"name":"x","__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"settings":{"__proto__":{"uiStyle":"hifi","polluted":1},"customTheme":{"__proto__":{"enabled":true}},"backgroundEffect":"custom"},"visualizer":{"layers":[{"__proto__":{"polluted":1},"type":"orb"}],"__proto__":{"polluted":1}}}`;
  const look = parseLook(bad);
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  expect(JSON.stringify(look)).not.toContain("polluted");
  expect(look.settings.uiStyle).toBe("material");
  expect(look.settings.customTheme.enabled).toBe(false);
});

test("says why something isn't a look", () => {
  for (const text of ["", "hello", "{}", "[]", "null", "{", "%%%", "x".repeat(900), JSON.stringify({ ...base, app: "other" }), JSON.stringify({ ...base, version: "1" }), JSON.stringify({ ...base, version: 0 }), "https://example.com/#look="]) {
    expect(() => parseLook(text)).toThrow("isn't a Glint look");
  }
  expect(() => parseLook(JSON.stringify({ ...base, version: 3 }))).toThrow("newer version");
  expect(() => parseLook(JSON.stringify({ ...base, junk: "x".repeat(20_000) }))).toThrow("too large");
  expect(() => parseLook("[".repeat(15_000))).toThrow("isn't a Glint look");
});

test("damaged and hostile looks never get anything unexpected through", () => {
  // The same numbers each time, so a failure can be repeated
  let seed = 7;
  const random = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const values = [null, true, false, 0, -1, 1e999, 1e-9, NaN, "", "dark", "custom", "#fff", "#ffffff", "<img src=x onerror=alert(1)>", "url(//example.com)", "__proto__", [], {}, [[]], ["#ffffff"], { length: 9 }, { enabled: 1 }];
  const looks = files.map((f) => JSON.parse(readFileSync(new URL(f, folder), "utf8")));
  const damage = (node: Record<string, unknown>, depth = 0) => {
    for (const key of [...Object.keys(node), "extra"]) {
      const child = node[key];
      if (random(3) === 0 && !(depth === 0 && ["app", "type", "version"].includes(key))) node[key] = values[random(values.length)];
      else if (child && typeof child === "object") damage(child as Record<string, unknown>, depth + 1);
    }
  };
  const isClean = (v: unknown): boolean =>
    typeof v === "number" ? Number.isFinite(v) : typeof v === "object" && v !== null ? Object.values(v).every(isClean) : true;
  for (let i = 0; i < 3000; i++) {
    const damaged = structuredClone(looks[i % looks.length]);
    damage(damaged);
    const { name: _name, author: _author, visualizer, settings } = parseLook(JSON.stringify(damaged));
    const rest = { settings, layers: visualizer?.layers, palette: visualizer?.palette };
    expect(JSON.stringify(rest)).not.toMatch(/[<>()]|\/\/|extra|__proto__/);
    expect(isClean(rest)).toBe(true);
    expect(settings.backgroundEffect === "custom").toBe(Boolean(visualizer));
    // Reading it again changes nothing
    const look = { name: "x", settings, visualizer } as Look;
    expect(parseLook(lookCode(look)).settings).toEqual(settings);
  }
  // Codes with random changes either fail with a message or are fine
  const code = lookCode(parseLook(JSON.stringify(looks[0])));
  for (let i = 0; i < 1500; i++) {
    const at = random(code.length);
    const text = random(2) ? code.slice(0, at) + String.fromCharCode(33 + random(90)) + code.slice(at + 1) : code.slice(0, at);
    try {
      expect(isClean(parseLook(text).settings)).toBe(true);
    } catch (e) {
      expect((e as Error).message).toMatch(/Glint/);
    }
  }
});

test("a look's visualizer is added once and never replaces one with the same ID", () => {
  const mine = readVisualizer({ id: "look", name: "Mine", layers: [{ type: "grid" }] })!;
  const look = parse({ settings: { backgroundEffect: "custom" }, visualizer: { id: "cyber-horizon", name: "Theirs", layers: [{ type: "orb" }] } });
  const first = lookPrefs(look, { customVisualizers: [mine] }, "new-1");
  expect(first.customVisualizers).toHaveLength(2);
  expect(first.customVisualizers![0]).toBe(mine);
  expect(first.activeCustomVisualizerId).toBe("new-1");
  const again = lookPrefs(look, { customVisualizers: first.customVisualizers! }, "new-2");
  expect(again.customVisualizers).toBeUndefined();
  expect(again.activeCustomVisualizerId).toBe("new-1");
  // The look Glint has now is this one, so Settings can say so
  const now = lookFrom({ ...first, soloistApiKey: "secret" } as never, "Now");
  expect(sameLook(now, look)).toBe(true);
  expect(lookFile(now)).not.toContain("secret");
});

test("a custom visualizer that's missing leaves the usual background", () => {
  expect(parse({ settings: { backgroundEffect: "custom" } })).toMatchObject({ settings: { backgroundEffect: "aurora" } });
});

test("saved looks are checked, and a backup adds to them", () => {
  const { name, settings } = parse({ settings: { uiStyle: "swiss" } });
  const saved = readSavedLooks([{ id: "a", name, settings }, { id: "a", name }, { name }, null, "x", { id: "b", name: "B", settings: { uiStyle: "nope" } }]);
  expect(saved.map((l) => [l.id, l.settings.uiStyle])).toEqual([["a", "swiss"], ["b", "material"]]);
  expect(readSavedLooks("x")).toEqual([]);
  expect(mergeLooks([{ ...saved[0], name: "Old" }, { ...saved[1], id: "c" }], saved).map((l) => [l.id, l.name])).toEqual([["a", name], ["c", "B"], ["b", "B"]]);
});

test("the gallery page has every look and no HTML from one", () => {
  const page = buildLooksPage("<ul><!-- LOOKS --></ul>", [{ id: "x", look: { ...parse({ name: `<script>"&'` }), author: "<b>" } }]);
  expect(page).toContain("&lt;script&gt;&quot;&amp;&#39;");
  expect(page).not.toContain("<script>");
  expect(page).not.toContain("<b>");
  const template = readFileSync(new URL("../site/looks.html", import.meta.url), "utf8");
  const real = buildLooksPage(template, readGallery());
  for (const file of files) expect(real).toContain(`./looks/${file.replace(".json", ".webp")}`);
});
