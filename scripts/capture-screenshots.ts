/**
 * Takes the landing page screenshots from the web demo and saves them to site/screenshots/.
 * Run with `bun run screenshots`. Needs Edge or Chrome; set BROWSER to use a specific one.
 * Add names to take only those, such as `bun run scripts/capture-screenshots.ts lyrics neon-drive`.
 * SHOTS_DIR saves them somewhere else.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { lookPrefs } from "../src/lib/looks";
import { readGallery } from "./looks-page";

interface Shot {
  name: string;
  /** Folder under site/. */
  folder?: string;
  view?: string;
  width: number;
  height: number;
  scale: number;
  prefs?: Record<string, unknown>;
  /** Runs in the page once it has loaded. `click(text)` presses the button with that text or label. */
  setup?: string;
  /** Captures only this element instead of the whole page. */
  clip?: string;
  /** The lyrics scroll narrow screens down to the current line, so go back up to show the cover. */
  scrollToTop?: boolean;
}

const SHOTS: Shot[] = [
  { name: "ambient", view: "ambient", width: 1280, height: 800, scale: 1.5, prefs: { uiStyle: "glass", backgroundEffect: "aurora" } },
  { name: "library", view: "library", width: 1280, height: 800, scale: 1.5, setup: `await click("Play Docking Sequence by Velvet Circuit"); await click("Albums")` },
  { name: "lyrics", view: "library", width: 1280, height: 800, scale: 1.5, setup: `await click("Play Golden Hour Horizon by Solstice Club"); await click("Karaoke")`, scrollToTop: true },
  { name: "visualizer", view: "ambient", width: 1280, height: 800, scale: 1.5, prefs: { uiStyle: "liquid", backgroundEffect: "matrix" } },
  { name: "stats", view: "stats", width: 1280, height: 800, scale: 1.5 },
  { name: "phone-library", view: "library", width: 390, height: 844, scale: 2, setup: `await click("Play Butter and Brass by Saffron Avenue")` },
  { name: "phone-player", view: "ambient", width: 390, height: 844, scale: 2, prefs: { uiStyle: "material" }, scrollToTop: true },
  { name: "deskthing", view: "deskthing", width: 1280, height: 900, scale: 1.5, prefs: { uiStyle: "material", showDeskThingControls: true }, clip: "[data-deskthing-screen]" },
  { name: "widget", view: "widget", width: 640, height: 400, scale: 2, prefs: { uiStyle: "glass" }, setup: `document.querySelectorAll("main > p, main > button").forEach((e) => e.remove()); document.querySelector("main").style.padding = "16px"` },
  { name: "obs", view: "obs", width: 1000, height: 720, scale: 1.5, prefs: { obsAlign: "center", obsScale: 1.3 }, clip: "[data-obs-stage]" },
  { name: "tv", view: "tv", width: 1280, height: 720, scale: 1.5, prefs: { uiStyle: "glass" } },
  ...readGallery().map(({ id, look }): Shot => ({
    name: id, folder: "looks", view: "ambient", width: 1280, height: 800, scale: 1, prefs: { ...lookPrefs(look, { customVisualizers: [] }, "look") },
  })),
];
const only = process.argv.slice(2);
const wanted = only.length > 0 ? SHOTS.filter((shot) => only.includes(shot.name)) : SHOTS;

const root = resolve(import.meta.dir, "..");
const demoDir = resolve(root, "dist-demo");
const outDir = (shot: Shot) => process.env.SHOTS_DIR ?? resolve(root, "site", shot.folder ?? "screenshots");

const browser = [
  process.env.BROWSER,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((path) => path && existsSync(path));
if (!browser) throw new Error("Edge or Chrome wasn't found. Set BROWSER to its path.");
if (!existsSync(join(demoDir, "index.html"))) throw new Error("Run `bun run build:demo` first.");

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (req) => {
    const { pathname } = new URL(req.url);
    return new Response(Bun.file(join(demoDir, pathname === "/" ? "index.html" : pathname)));
  },
});

const profile = mkdtempSync(join(tmpdir(), "glint-shots-"));
const proc = Bun.spawn(
  [browser, "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--autoplay-policy=no-user-gesture-required", "--mute-audio", "--hide-scrollbars", "about:blank"],
  { stdout: "ignore", stderr: "ignore" }
);

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function debugPort(): Promise<string> {
  const file = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100; i++) {
    // Bun.file().exists() can keep saying no on a Mac
    const port = existsSync(file) && readFileSync(file, "utf8").split("\n")[0].trim();
    if (port) return port;
    await sleep(100);
  }
  throw new Error("The browser didn't start.");
}

async function capture(port: string, shot: Shot) {
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((done) => (ws.onopen = done));
  let nextId = 1;
  const pending = new Map<number, (message: any) => void>();
  ws.onmessage = (e) => {
    const message = JSON.parse(String(e.data));
    pending.get(message.id)?.(message);
  };
  let sessionId: string | undefined;
  const send = (method: string, params: object = {}) =>
    new Promise<any>((done, fail) => {
      const id = nextId++;
      pending.set(id, (m) => (m.error ? fail(new Error(`${method}: ${m.error.message}`)) : done(m.result)));
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  const run = async (body: string) => {
    const result = await send("Runtime.evaluate", { expression: `(async () => { ${body} })()`, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(`${shot.name}: ${result.exceptionDetails.exception?.description}`);
  };

  // A private window for each shot, so they don't share settings and none sits in a background tab
  const { browserContextId } = await send("Target.createBrowserContext");
  const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId, newWindow: true });
  sessionId = (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId;
  await send("Page.enable");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Emulation.setDeviceMetricsOverride", {
    width: shot.width, height: shot.height, deviceScaleFactor: shot.scale, mobile: false,
  });
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `localStorage.setItem("glint_companion_prefs_v1", ${JSON.stringify(JSON.stringify({ ambientAutoHide: false, surprises: false, ...shot.prefs }))});`,
  });
  const query = shot.view ? `?view=${shot.view}` : "";
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/${query}` });
  await sleep(2500);
  await run(`
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const click = async (text) => {
      const button = [...document.querySelectorAll("button")].find((b) =>
        [b.ariaLabel, b.title, b.textContent.trim()].includes(text));
      if (!button) throw new Error("No button called " + text);
      button.click();
      await wait(500);
    };
    // Hidden and not removed, since React still counts on it
    document.head.insertAdjacentHTML("beforeend", "<style>[data-demo-switcher] { display: none !important }</style>");
    ${shot.setup ?? ""}
  `);
  // Long enough for the lyrics to get going and the colors to settle
  await sleep(13_000);
  if (shot.scrollToTop) {
    await run(`for (const el of document.querySelectorAll("*")) if (el.scrollTop) el.scrollTop = 0;`);
    await sleep(300);
  }
  let clip: object | undefined;
  if (shot.clip) {
    const box = await send("Runtime.evaluate", {
      expression: `(() => { const r = document.querySelector(${JSON.stringify(shot.clip)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, scale: 1 }; })()`,
      returnByValue: true,
    });
    clip = box.result.value;
    if (!clip) throw new Error(`${shot.name}: nothing matches ${shot.clip}`);
  }
  const { data } = await send("Page.captureScreenshot", { format: "webp", quality: 84, clip });
  mkdirSync(outDir(shot), { recursive: true });
  await Bun.write(join(outDir(shot), `${shot.name}.webp`), Buffer.from(data, "base64"));
  console.log(`${shot.name}.webp  ${Math.round((data.length * 3) / 4 / 1024)} KB`);
  ws.close();
}

try {
  const port = await debugPort();
  await Promise.all(wanted.map((shot) => capture(port, shot)));
} finally {
  server.stop(true);
  proc.kill();
  await proc.exited;
  await sleep(500);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
