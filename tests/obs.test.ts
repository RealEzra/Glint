import { expect, test } from "bun:test";
import * as app from "../src/lib/obs";
import { lookLink, mergeObsPresets, OBS_DEFAULTS, obsParams, overlayLooks, overlaySize, presetInUse, readObsConfig, readObsPresets, sameObsConfig } from "../src/lib/obs";
import { overlaySurfaceStyle, surfaceRadius } from "../src/lib/obsSurface";
import { contrastRatio, hexLuminance } from "../src/lib/theme/contrast";

const html = await Bun.file(new URL("../src-tauri/src/obs.html", import.meta.url)).text();
const script = html.match(/<script>([\s\S]*)<\/script>/)![1];
/** The overlay is a page of its own, so its copies are taken out of the file. */
const own = (name: string) => script.match(new RegExp(`^  function ${name}\\([\\s\\S]*?^  }$`, "m"))![0];
const page = new Function(`${own("readChangeMs")}\n${own("createSongPopup")}\n${own("readableAccent")}\nreturn { readChangeMs, createSongPopup, readableAccent };`)() as Pick<
  typeof app,
  "readChangeMs" | "createSongPopup" | "readableAccent"
>;

for (const [where, { readChangeMs, createSongPopup, readableAccent }] of [["Glint", app], ["obs.html", page]] as const) {
  test(`${where}: every cover color can be read on dark and light overlays`, () => {
    // The surfaces of the Glass and Light looks over a medium gray
    const [dark, light] = [hexLuminance("#27272e"), hexLuminance("#dfe0e2")];
    for (const hex of ["#5f33ac", "#8b0000", "#0b1a6b", "#c01010", "#000000", "#ffffff", "#e8d44d", "#a1a1aa", "", "red"]) {
      expect(contrastRatio(hexLuminance(readableAccent(hex, "dark")), dark)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hexLuminance(readableAccent(hex, "light")), light)).toBeGreaterThanOrEqual(4.5);
    }
    expect(hexLuminance(readableAccent("#0b1a6b", "clear"))).toBeGreaterThanOrEqual(0.5);
    // Good ones stay as they are
    expect(readableAccent("#1db954", "dark")).toBe("#1db954");
    expect(readableAccent("#5f33ac", "light")).toBe("#5f33ac");
  });

  test(`${where}: links without a time, or a wrong one, keep the overlay up`, () => {
    for (const value of [null, "", "0", "-4", "soon"]) expect(readChangeMs(value)).toBe(0);
    expect(["8", "2.5", "0.1", "900"].map(readChangeMs)).toEqual([8000, 2500, 1000, 60_000]);
    const left = createSongPopup(0);
    expect(left("A", true, 0)).toBe(Infinity);
    expect(left("A", true, 1e9)).toBe(Infinity);
    expect(left("A", false, 1e9)).toBe(0);
  });

  test(`${where}: shows each new song for the chosen time`, () => {
    const left = createSongPopup(8000);
    // Also the first song, so people can see that the overlay works
    expect(left("A", true, 1000)).toBe(8000);
    expect(left("A", true, 4000)).toBe(5000);
    expect(left("A", true, 9000)).toBe(0);
    expect(left("B", true, 20_000)).toBe(8000);
    // Skipping starts the time over
    expect(left("C", true, 27_000)).toBe(8000);
    expect(left("C", true, 34_000)).toBe(1000);
  });

  test(`${where}: pausing isn't a new song, and a song picked while paused waits`, () => {
    const left = createSongPopup(8000);
    expect(left("A", true, 0)).toBe(8000);
    expect(left("A", false, 2000)).toBe(0);
    expect(left("A", true, 3000)).toBe(5000);
    expect(left("A", false, 60_000)).toBe(0);
    // Between songs, some players report nothing for a moment
    expect(left("", false, 61_000)).toBe(0);
    expect(left("A", true, 62_000)).toBe(0);
    expect(left("B", false, 63_000)).toBe(0);
    expect(left("B", true, 90_000)).toBe(8000);
  });
}

test("links only change when the new mode is on, and carry the whole look", () => {
  const usual = readObsConfig({});
  expect(usual).toEqual(OBS_DEFAULTS);
  expect(obsParams(usual).toString()).toBe(
    "layout=glass-pill&theme=glass&font=system&anim=slide-up&autohide=1&lyrics=1&eq=1&progress=1&album=0&time=0&cover=1&flip=0&glow=1&scale=1.00&opacity=0.84&radius=20&align=left"
  );
  expect(obsParams({ ...usual, obsChangeOnly: true, obsChangeSeconds: 12 }).get("change")).toBe("12");
  expect(obsParams({ ...usual, obsAccentOverride: "#ff0000" }).get("accent")).toBe("#ff0000");
  // The page has to read every option by the same name
  expect(obsParams({ ...usual, obsBeat: true }).get("beat")).toBe("1");
  const all = obsParams({ ...usual, obsChangeOnly: true, obsAccentOverride: "#ff0000", obsBeat: true });
  for (const key of all.keys()) expect(script).toContain(`p.get("${key}")`);
});

test("saved presets are checked, because backups can be edited", () => {
  const good = { id: "1", name: " Gaming ", config: { obsLayout: "vinyl", obsRadius: 0, obsFlip: true } };
  const [preset, ...rest] = readObsPresets([
    good, { ...good, name: "Same id" }, null, "x", { id: "2", name: " " }, { name: "No id" },
  ]);
  expect(rest).toEqual([]);
  expect(preset).toEqual({ id: "1", name: "Gaming", config: { ...OBS_DEFAULTS, obsLayout: "vinyl", obsRadius: 0, obsFlip: true } });
  expect(readObsPresets({})).toEqual([]);
  const bad = readObsConfig({ obsLayout: "huge", obsScale: 99, obsOpacity: "1", obsAccentOverride: "red", obsChangeSeconds: 0, uiStyle: "glass" });
  expect(bad).toEqual({ ...OBS_DEFAULTS, obsScale: 2, obsChangeSeconds: 3 });
});

test("restoring a backup keeps presets made since then", () => {
  const preset = (id: string, name: string) => ({ id, name, config: readObsConfig({}) });
  const merged = mergeObsPresets([preset("a", "New name"), preset("b", "Newer")], [preset("a", "Old name"), preset("c", "Only saved")]);
  expect(merged.map((p) => p.name)).toEqual(["Old name", "Newer", "Only saved"]);
  expect(mergeObsPresets([preset("a", "Mine")], [])).toHaveLength(1);
});

test("a preset counts as in use until something changes", () => {
  const look = readObsConfig({ obsTheme: "hifi" });
  expect(sameObsConfig(look, { ...look })).toBe(true);
  expect(sameObsConfig(look, { ...look, obsGlow: false })).toBe(false);
});

/** Runs the whole page with stand-ins for the browser, and a clock that only moves when told. */
function openPage(query: string) {
  let now = 0;
  let timers: { id: number; at: number; run: () => void }[] = [];
  let ids = 0;
  let answer: object | null = null;
  const element = () => {
    const classes = new Set<string>();
    return {
      classes, style: { setProperty() {} }, dataset: {}, textContent: "", innerHTML: "",
      querySelectorAll: () => [], replaceChildren() {},
      classList: {
        add: (...names: string[]) => names.forEach((n) => classes.add(n)),
        toggle: (n: string, on: boolean) => void (on ? classes.add(n) : classes.delete(n)),
      },
    };
  };
  const [wrap, widget] = [element(), element()];
  wrap.classes.add("hidden");
  const setTimeout = (run: () => void, ms: number) => {
    timers.push({ id: ++ids, at: now + ms, run });
    return ids;
  };
  new Function("location", "document", "history", "performance", "Date", "fetch", "setTimeout", "clearTimeout", script)(
    { search: `?${query}`, hash: "", pathname: "/obs" },
    { documentElement: element(), body: element(), getElementById: (id: string) => (id === "wrap" ? wrap : widget) },
    {}, { now: () => now }, { now: () => now },
    async () => {
      if (!answer) throw new TypeError("Failed to fetch");
      return { ok: true, status: 200, json: async () => ({ media: answer }) };
    },
    setTimeout, (id: number) => (timers = timers.filter((t) => t.id !== id))
  );
  const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  return {
    play: (title: string, isPlaying = true) => (answer = { active: true, title, artist: "Artist", isPlaying }),
    lose: () => (answer = null),
    /** Whether the overlay shows after this many more milliseconds. */
    async after(ms: number) {
      const end = now + ms;
      await settle();
      for (;;) {
        const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        timers = timers.filter((t) => t !== next);
        now = next.at;
        next.run();
        await settle();
      }
      now = end;
      return !wrap.classes.has("hidden");
    },
  };
}

test("the page shows song changes for a while, through pauses and lost connections", async () => {
  const page = openPage("change=8");
  expect(await page.after(600)).toBe(false);
  page.play("A");
  expect(await page.after(600)).toBe(true);
  expect(await page.after(6500)).toBe(true);
  expect(await page.after(1500)).toBe(false);
  page.play("B");
  expect(await page.after(600)).toBe(true);
  page.play("B", false);
  expect(await page.after(600)).toBe(false);
  page.play("B");
  expect(await page.after(600)).toBe(true);
  expect(await page.after(10_000)).toBe(false);
  // Coming back with the same song isn't a change, but a new one is
  page.lose();
  await page.after(20_000);
  page.play("B");
  expect(await page.after(600)).toBe(false);
  page.play("C");
  expect(await page.after(600)).toBe(true);
  page.lose();
  expect(await page.after(4000)).toBe(false);
});

test("the page still stays up with links from before", async () => {
  const page = openPage("layout=vinyl&autohide=0");
  page.play("A");
  expect(await page.after(600)).toBe(true);
  expect(await page.after(600_000)).toBe(true);
  page.play("A", false);
  expect(await page.after(600)).toBe(true);
  page.lose();
  expect(await page.after(4000)).toBe(false);
  page.play("A");
  expect(await page.after(600)).toBe(true);
});

test("no calc() in the page is thrown away for a missing space", () => {
  const sums = html.match(/calc\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g)!;
  expect(sums.length).toBeGreaterThan(5);
  // Names like --op and values like -4px are fine
  for (const sum of sums) expect(sum).not.toMatch(/[\d)a-z%][+-](?=[\d(.v])|[\d)] [+-](?! )/);
});

test("the link for requests keeps the look, and the page reads it", () => {
  // A look that pulses and only shows song changes, which a list doesn't do
  const look = obsParams(readObsConfig({ obsTheme: "hifi", obsChangeOnly: true, obsBeat: true })).toString();
  const page = openLivePage(lookLink(undefined, "requests"), look);
  expect(page.widget.classes.has("theme-hifi") && page.widget.classes.has("requests")).toBe(true);
  expect(page.opened).toEqual(["/api/requests?look=current"]);
});

test("the overlay in OBS follows the look its link names", async () => {
  const gaming = { id: "a b", name: "Gaming", config: readObsConfig({ obsTheme: "swiss" }) };
  const looks = overlayLooks({ ...readObsConfig({ obsLayout: "vinyl" }), coverShape: "rounded", obsPresets: [gaming] });
  expect(Object.keys(looks)).toEqual(["a%20b", "current"]);
  expect(looks.current).toContain("layout=vinyl");
  expect(lookLink("a b")).toBe("look=a%20b");

  const page = openLivePage(lookLink("a b"), looks["a%20b"]);
  expect(page.widget.classes.has("theme-swiss")).toBe(true);
  expect(page.opened).toEqual(["/api/overlay?lyrics=1&look=a%20b"]);
  await page.answer({ look: looks["a%20b"] });
  // Glint has just started and doesn't know its looks yet
  await page.answer({});
  expect(page.reloads()).toBe(0);
  await page.answer({ look: looks.current });
  await page.answer({ look: looks.current });
  expect(page.reloads()).toBe(1);

  // Links from before have the look themselves
  const old = openLivePage("layout=vinyl&theme=light");
  expect(old.widget.classes.has("theme-light")).toBe(true);
  expect(old.opened).toEqual(["/api/overlay?lyrics=1"]);
});

/** Just enough of a page for the parts that make their own elements. */
function openLivePage(query: string, look = "") {
  let now = 0;
  let reloads = 0;
  const animated: object[] = [];
  const opened: string[] = [];
  const parts: Record<string, Record<string, any>> = {};
  /** Everything the page set on the document, such as --op. */
  const set = new Map<string, string>();
  let pulses: { onmessage?: (e: { data: string }) => void } = {};
  let answer: object = {};
  const element = (): Record<string, any> => {
    const classes = new Set<string>();
    const el: Record<string, any> = {
      classes, children: [], className: "", textContent: "", innerHTML: "", dataset: {}, style: { setProperty() {} },
      append: (...c: object[]) => el.children.push(...c),
      replaceChildren: (...c: object[]) => (el.children = c),
      animate: (frames: object) => (animated.push(frames), { cancel() {} }),
      // The parts the page made from its own HTML
      querySelectorAll: () => (el.innerHTML.includes('data-id="list"') ? [list] : [...el.innerHTML.matchAll(/data-id="(\w+)"/g)].map(([, id]) => (parts[id] = { ...element(), dataset: { id } }))),
      classList: {
        add: (...n: string[]) => n.forEach((c) => classes.add(c)), contains: (n: string) => classes.has(n),
        toggle: (n: string, on: boolean) => void (on ? classes.add(n) : classes.delete(n)),
      },
    };
    return el;
  };
  const list = { ...element(), dataset: { id: "list" } } as Record<string, any>;
  list.replaceChildren = (...c: object[]) => (list.children = c);
  const [wrap, widget] = [element(), element()];
  const run: (() => void)[] = [];
  // Glint fills in the look
  const filled = script.replace('const LOOK = "";', `const LOOK = ${JSON.stringify(look)};`);
  new Function("location", "document", "history", "performance", "fetch", "setTimeout", "clearTimeout", "EventSource", filled)(
    { search: `?${query}`, hash: "", pathname: "/obs", reload: () => reloads++ },
    { documentElement: { ...element(), style: { setProperty: (name: string, value: string) => set.set(name, value) } }, body: element(), getElementById: (id: string) => (id === "wrap" ? wrap : widget), createElement: element },
    {}, { now: () => now },
    async (url: string) => (opened.push(url), { ok: true, status: 200, json: async () => answer }),
    (f: () => void) => run.push(f), () => {},
    class { constructor(url: string) { opened.push(url); pulses = this as typeof pulses; } }
  );
  return {
    wrap, widget, list, parts, set, opened, animated, reloads: () => reloads,
    answer: async (next: object) => {
      answer = next;
      run.splice(0).forEach((f) => f());
      for (let i = 0; i < 10; i++) await Promise.resolve();
    },
    pulse: (at: number, data = "100") => {
      now = at;
      pulses.onmessage?.({ data });
    },
  };
}

test("only overlays that ask for it follow the music, and never flash fast", async () => {
  expect(openLivePage("layout=vinyl").opened).not.toContain("/api/pulses");
  const page = openLivePage("layout=vinyl&beat=1");
  expect(page.opened).toContain("/api/pulses");
  // Ten seconds with thirty pulses a second
  for (let ms = 1; ms <= 10_000; ms += 33) page.pulse(ms);
  // The surface and its light each time
  expect(page.animated.length / 2).toBeLessThanOrEqual(30);
  expect(page.animated.length).toBeGreaterThan(40);
});

test("the overlay with requests shows names as plain text, and hides without any", async () => {
  const page = openLivePage("view=requests&theme=hifi&beat=1");
  expect(page.opened).toEqual(["/api/requests"]);
  await page.answer({});
  await page.answer({ requests: { playing: null, waiting: [], total: 0 } });
  await page.answer({ requests: { playing: null, waiting: [], total: 0 } });
  expect(page.wrap.classes.has("hidden")).toBe(true);
  const waiting = Array.from({ length: 7 }, (_, i) => ({ title: `<img src=x onerror=alert(1)> ${i}`, artist: "A", user: "<b>Bob</b>" }));
  await page.answer({ requests: { playing: { title: "Now", artist: "", user: "Eve" }, waiting, total: 9 } });
  expect(page.wrap.classes.has("hidden")).toBe(false);
  const rows = page.list.children as Record<string, any>[];
  expect(rows).toHaveLength(6);
  expect(rows[0].children[0].textContent).toBe("Playing now, requested by Eve");
  expect(rows[1].textContent).toBe("<img src=x onerror=alert(1)> 0 · A");
  expect(rows[1].children[0].textContent).toBe("Requested by <b>Bob</b>");
  expect(rows[5].textContent).toBe("and 5 more");
  expect(rows.every((r) => r.innerHTML === "")).toBe(true);
});

/** What the page's CSS says about a surface, with the numbers filled in and the sums done. */
function pageSurface(theme: string, opacity: number, radius: number, accent: string, glow: boolean) {
  const rule = (selector: string) => html.match(new RegExp(`^  ${selector.replaceAll(".", "\\.")} \\{([\\s\\S]*?)\\}`, "m"))?.[1] ?? "";
  const said = new Map<string, string>();
  for (const text of [rule(".widget"), rule(`.widget.theme-${theme}`)]) {
    for (const part of text.replace(/\/\*.*?\*\//g, "").split(";")) {
      const at = part.indexOf(":");
      if (at > 0) said.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
    }
  }
  const color = said.get("border-color");
  if (color) said.set("border", `1px solid ${color}`);
  const light = rule(".widget.has-glow").replace("--glow:", "").replace(";", "").trim();
  const value = (key: string) => {
    let v = (said.get(key) ?? "")
      .replaceAll("var(--glow)", glow ? light : "")
      .replace(/var\(--op, ?0\.84\)/g, String(opacity)).replaceAll("var(--r)", `${radius}px`).replaceAll("var(--accent, #1db954)", accent);
    // The innermost sums first
    for (let sum; (sum = /\b(calc|min|max)\(([^()]*)\)/.exec(v)); ) {
      const unit = sum[2].includes("px") ? "px" : "";
      const done = new Function(`return ${sum[1] === "calc" ? "" : `Math.${sum[1]}`}(${sum[2].replaceAll("px", "")})`)() as number;
      v = v.slice(0, sum.index) + done + unit + v.slice(sum.index + sum[0].length);
    }
    return v;
  };
  return { background: value("background"), border: value("border"), borderRadius: value("border-radius"), boxShadow: value("box-shadow") };
}

test("the preview and the overlay in OBS have the same surface with every theme", () => {
  const plain = (v: unknown) => String(v).replace(/\s+/g, "").replace(/,+$/, "").replace(/^none$/, "").replace(/\d*\.\d+|\d+\.\d*/g, (n) => String(+Number(n).toFixed(3)));
  for (const theme of ["glass", "material", "liquid", "hardware", "brutalist", "hifi", "swiss", "light"] as const) {
    for (const [opacity, radius, glow] of [[0.84, 20, true], [0.3, 0, false], [1, 36, true]] as const) {
      const preview = overlaySurfaceStyle({ layout: "glass-pill", theme, opacity, radius, accent: "#e2543a", glow });
      for (const [key, value] of Object.entries(pageSurface(theme, opacity, radius, "#e2543a", glow))) {
        expect(`${theme} ${key} ${plain(value)}`).toBe(`${theme} ${key} ${plain(preview[key as keyof typeof preview])}`);
      }
    }
  }
  // Slim layouts follow the slider too, a bit rounder than the others
  expect(html).toContain(".widget.compact, .widget.ticker { --r: calc(var(--radius, 20px) * 1.4); }");
  expect([surfaceRadius("ticker", 0), surfaceRadius("compact", 20), surfaceRadius("poster", 20)]).toEqual([0, 28, 20]);
  expect(html).not.toMatch(/\.widget\.(compact|ticker) \{[^}]*border-radius/);
});

test("the overlay reads the look the way the preview does", () => {
  const classes = (query: string) => openLivePage(query).widget.classes as Set<string>;
  expect(classes("layout=material-card&theme=glass").has("theme-material")).toBe(true);
  expect(classes("layout=material-card&theme=swiss").has("theme-swiss")).toBe(true);
  expect(classes("layout=vinyl&flip=1").has("flip")).toBe(true);
  for (const layout of ["poster", "lyrics-bar"]) expect(classes(`layout=${layout}&flip=1`).has("flip")).toBe(false);
  expect(classes("layout=ticker&shape=circle").has("shape-circle")).toBe(true);
  // Links from before, and anything made up
  for (const query of ["layout=ticker", "layout=ticker&shape=x%20y"]) expect([...classes(query)].some((c) => c.startsWith("shape-"))).toBe(false);
  const looks = overlayLooks({ ...readObsConfig({}), coverShape: "squircle", obsPresets: [{ id: "a", name: "A", config: readObsConfig({}) }] });
  expect([looks.a, looks.current].every((look) => look.endsWith("&shape=squircle"))).toBe(true);
});

test("a song without an artist or a length leaves nothing half written", async () => {
  const shown = async (query: string, media: object) => {
    const page = openLivePage(query);
    await page.answer({ media: { active: true, isPlaying: true, title: "Song", ...media } });
    return { text: (id: string) => page.parts[id].textContent as string, endless: page.widget.classes.has("endless") as boolean };
  };
  const none = "\u00a0";
  expect((await shown("layout=ticker", { artist: "" })).text("artist")).toBe(none);
  expect((await shown("layout=ticker", { artist: "A" })).text("artist")).toBe("— A");
  expect((await shown("layout=lyrics-bar", { artist: "" })).text("song")).toBe("Song");
  expect((await shown("layout=lyrics-bar&album=1", { artist: "", album: "B" })).text("song")).toBe("Song · B");
  const radio = await shown("time=1", { positionMs: 3_727_000, durationMs: 0 });
  expect([radio.endless, radio.text("position")]).toEqual([true, "1:02:07"]);
  expect((await shown("time=1", { positionMs: 67_000, durationMs: 200_000 })).endless).toBe(false);
});

test("a link with a wrong number still gives a readable overlay", () => {
  for (const query of ["opacity=abc", "opacity=", "radius=abc"]) expect([...openLivePage(query).set.values()].join()).not.toContain("NaN");
  expect(openLivePage("opacity=abc").set.get("--op")).toBe("0.84");
});

test("the size to enter in OBS grows with the overlay", () => {
  expect([overlaySize("glass-pill", 1), overlaySize("glass-pill", 1.1), overlaySize("ticker", 1.25)]).toEqual(["580 × 150", "638 × 165", "850 × 105"]);
  expect([overlaySize("vinyl", 0.75), overlaySize("requests", 2)]).toEqual(["435 × 117", "880 × 680"]);
});

test("changing a preset until it looks like another one moves on to that one", () => {
  const [plain, swiss] = [readObsConfig({}), readObsConfig({ obsTheme: "swiss" })];
  const presets = [{ id: "a", name: "A", config: plain }, { id: "b", name: "B", config: swiss }, { id: "c", name: "C", config: swiss }];
  expect(presetInUse(presets, plain, null)).toBe("a");
  expect(presetInUse(presets, { ...plain, obsGlow: false }, "a")).toBe("a");
  expect(presetInUse(presets, swiss, "a")).toBe("b");
  expect(presetInUse(presets, swiss, "c")).toBe("c");
  expect(presetInUse(presets, { ...plain, obsGlow: false }, null)).toBeNull();
});
