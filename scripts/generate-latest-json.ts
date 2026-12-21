import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function getArg(flag: string, fallback = ""): string {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const version = getArg("--version", "0.1.0");
const baseUrl = getArg("--base-url").replace(/\/$/, "");
const artifactsDir = getArg("--artifacts-dir", "release-artifacts");
const outPath = getArg("--out", "latest.json");

const platforms: Record<string, { signature: string; url: string }> = {};

function scanPlatform(subDir: string, platformKey: string, preferredExt: string) {
  const dir = join(artifactsDir, subDir);
  if (!existsSync(dir)) return;
  const files = readdirSync(dir);
  const sigFile =
    files.find((f) => f.endsWith(`${preferredExt}.sig`)) ??
    files.find((f) => f.endsWith(".sig"));
  if (!sigFile) return;

  const binFile = sigFile.slice(0, -4);
  if (!files.includes(binFile)) return;

  const signature = readFileSync(join(dir, sigFile), "utf8").trim();
  platforms[platformKey] = {
    signature,
    url: `${baseUrl}/${encodeURIComponent(binFile)}`,
  };
}

scanPlatform("windows", "windows-x86_64", ".exe");
scanPlatform("linux", "linux-x86_64", ".AppImage");

const manifest = {
  version,
  notes: `Glint ${version} release`,
  pub_date: new Date().toISOString(),
  platforms,
};

writeFileSync(outPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log(`Generated ${outPath} with platforms:`, Object.keys(platforms));
