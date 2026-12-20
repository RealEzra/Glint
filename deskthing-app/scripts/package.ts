import { copyFileSync, existsSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(scriptDir, "..");
const distDir = resolve(appDir, "dist");
const outZip = resolve(appDir, "..", "glint-deskthing.zip");

copyFileSync(resolve(appDir, "manifest.json"), resolve(distDir, "manifest.json"));

if (existsSync(outZip)) {
  rmSync(outZip);
}

// Use Python's built-in zipfile so packaging works identically on Linux/WSL/macOS/Windows without requiring `zip`
const pyScript = `
import os, sys, zipfile
dist_dir, out_zip = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out_zip, 'w', zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk(dist_dir):
        for f in files:
            full = os.path.join(root, f)
            rel = os.path.relpath(full, dist_dir)
            zf.write(full, rel)
print("Created", out_zip)
`;

const res = spawnSync("python3", ["-c", pyScript, distDir, outZip], {
  stdio: "inherit",
});

if (res.status !== 0) {
  process.exit(res.status ?? 1);
}
