import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { buildLooksPage, readGallery } from "./looks-page";

const root = resolve(import.meta.dir, "..");
const outDir = resolve(root, "dist-site");
const landingDest = resolve(outDir, "landing");
const demoDest = resolve(outDir, "demo");

// 1. Build the interactive Web Demo into dist-demo/
console.log("Building Glint Web Demo...");
const build = spawnSync("bun", ["run", "build:demo"], {
  cwd: root,
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (build.status !== 0) {
  process.exit(build.status ?? 1);
}

// 2. Assemble dist-site/landing and dist-site/demo for Cloudflare Workers Static Assets
rmSync(outDir, { recursive: true, force: true });
mkdirSync(landingDest, { recursive: true });
mkdirSync(demoDest, { recursive: true });

cpSync(resolve(root, "site"), landingDest, { recursive: true });

// The gallery of looks, and the script that checks shared ones
writeFileSync(resolve(landingDest, "looks.html"), buildLooksPage(readFileSync(resolve(root, "site/looks.html"), "utf8"), readGallery()));
// The page for a mixtape reads its link with Glint's own checks
for (const name of ["looks", "tape"]) {
  const script = await Bun.build({ entrypoints: [resolve(root, `scripts/${name}-client.ts`)], minify: true, target: "browser", format: "iife" });
  if (!script.success) throw new AggregateError(script.logs, `${name}.js couldn't be built`);
  await Bun.write(resolve(landingDest, `${name}.js`), script.outputs[0]);
}

const iconSrc = resolve(root, "src-tauri/icons/icon.png");
if (existsSync(iconSrc)) {
  cpSync(iconSrc, resolve(landingDest, "icon.png"));
}

cpSync(resolve(root, "dist-demo"), demoDest, { recursive: true });

console.log(`Assembled Cloudflare Workers site in ${outDir}`);
