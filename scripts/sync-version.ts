/** Gives a release build the version of its tag, such as v0.7.0-dev.1. The release workflow runs it before each build. */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(process.argv[2] ?? resolve(import.meta.dir, ".."));
const version = (process.env.RELEASE_TAG ?? "").replace(/^v/i, "").trim();

if (/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  for (const name of ["src-tauri/tauri.conf.json", "package.json"]) {
    const path = resolve(root, name);
    writeFileSync(path, `${JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), version }, null, 2)}\n`);
  }
  const cargo = resolve(root, "src-tauri/Cargo.toml");
  writeFileSync(cargo, readFileSync(cargo, "utf8").replace(/^version\s*=\s*"[^"]+"/m, `version = "${version}"`));
  console.log("Synced version to", version);
} else {
  console.log("This tag has no version in it, so the one in the files stays.");
}
