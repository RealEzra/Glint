import { expect, test } from "bun:test";
import { codeInAddress, parseLook } from "../src/lib/looks";
import worker from "../worker/index";

/** Answers with the path of the file that was asked for. */
const env = { ASSETS: { fetch: async (input: Request) => new Response(new URL(input.url).pathname) } } as unknown as Parameters<typeof worker.fetch>[1];
const open = (address: string) => worker.fetch(new Request(address), env, { waitUntil: () => {} });

test("the gallery of looks is at /looks", async () => {
  expect(await (await open("https://glintmedia.app/looks")).text()).toBe("/landing/looks.html");
  expect(await (await open("https://glintmedia.app/looks/neon-drive.webp")).text()).toBe("/landing/looks/neon-drive.webp");
  // Links shared before, and an ending slash, which would break the page's own links
  for (const old of ["looks.html", "looks/"]) {
    const res = await open(`https://glintmedia.app/${old}`);
    expect(res.status).toBe(301);
    expect(res.headers.get("Location")).toBe("https://glintmedia.app/looks");
  }
});

test("links to a Jam open their page, with the code left in the address", async () => {
  for (const path of ["jam", "jam/ABCD-2345", "jam/nonsense"]) {
    expect(await (await open(`https://glintmedia.app/${path}`)).text()).toBe("/landing/jam.html");
  }
  const page = await Bun.file(new URL("../site/jam.html", import.meta.url)).text();
  // Anything relative would be looked for inside /jam/
  for (const [, address] of page.matchAll(/(?:href|src)="([^"]+)"/g)) expect(address).toMatch(/^(\/|https:)/);
  for (const [, file] of page.matchAll(/(?:href|src)="\/([a-z]+\.(?:js|css))"/g)) {
    expect(await Bun.file(new URL(`../site/${file}`, import.meta.url)).exists()).toBe(true);
  }
});

test("a link to a mixtape opens its page, which says nothing to anyone", async () => {
  for (const path of ["tape", "tape/"]) expect(await (await open(`https://glintmedia.app/${path}`)).text()).toBe("/landing/tape.html");
  const page = await Bun.file(new URL("../site/tape.html", import.meta.url)).text();
  expect(page).toContain('content="noindex"');
  expect(page).toContain('content="no-referrer"');
  for (const [, address] of page.matchAll(/(?:href|src)="([^"]+)"/g)) expect(address).toMatch(/^(\/|https:)/);
  const script = await Bun.file(new URL("../scripts/tape-client.ts", import.meta.url)).text();
  expect(script).not.toMatch(/innerHTML|insertAdjacentHTML|fetch\(/);
  for (const [, id] of script.matchAll(/byId\("(\w+)"\)/g)) expect(page).toContain(`id="${id}"`);
});

const siteFile = (name: string) => Bun.file(new URL(`../site/${name}`, import.meta.url)).text();

test("the website offers a download only for systems that Glint runs on", async () => {
  const detect = (await siteFile("main.js")).match(/function detectOs\(\) \{[\s\S]*?\n\}/)![0];
  const system = (userAgent: string, maxTouchPoints = 0) => new Function("navigator", `${detect} return detectOs();`)({ userAgent, maxTouchPoints });
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
  expect(system(mac)).toBe("macos");
  expect(system(mac, 5)).toBeNull();
  expect(system("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148")).toBeNull();
  expect(system("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0")).toBe("windows");
  expect(system("Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0")).toBe("linux");
  expect(system("Mozilla/5.0 (Linux; Android 15; SM-S938B) Chrome/140.0")).toBe("android");
  expect(system("Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) Chrome/140.0")).toBeNull();
});

test("the picture of the visualizer opens that look", async () => {
  const address = (await siteFile("index.html")).match(/href="([^"]+#look=[^"]+)"/)![1];
  expect(parseLook(codeInAddress(address)!).settings).toMatchObject({ uiStyle: "liquid", backgroundEffect: "matrix" });
});

test("the links to the demo open something there", async () => {
  const shell = await Bun.file(new URL("../src/MainShell.tsx", import.meta.url)).text();
  const names = (list: string) => [...shell.match(new RegExp(`${list} = \\[(.*)\\]`))![1].matchAll(/"(.+?)"/g)].map((m) => m[1]);
  const views = [...names("DEMO_PAGES"), "ambient", "mobile", "widget", "deskthing", "obs", "tv"];
  for (const [, query] of (await siteFile("index.html")).matchAll(/demo\.glintmedia\.app\/\?([^"#]+)/g)) {
    const asked = new URLSearchParams(query.replaceAll("&amp;", "&"));
    expect(views).toContain(asked.get("view")!);
    if (asked.has("open")) expect(names("DEMO_WINDOWS")).toContain(asked.get("open")!);
  }
});
