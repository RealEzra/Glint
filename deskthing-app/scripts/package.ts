import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(scriptDir, "..");
const distDir = resolve(appDir, "dist");
const outZip = resolve(appDir, "..", "glint-deskthing.zip");

copyFileSync(resolve(appDir, "manifest.json"), resolve(distDir, "manifest.json"));

// DeskThing v0.11 loads server/index.js in an ESM Node worker; ensure server/package.json declares type: module
const serverDir = resolve(distDir, "server");
mkdirSync(serverDir, { recursive: true });
writeFileSync(
  resolve(serverDir, "package.json"),
  JSON.stringify({ type: "module" }, null, 2) + "\n"
);

const iconsSrc = resolve(appDir, "icons");
const iconsDst = resolve(distDir, "icons");
if (existsSync(iconsSrc)) {
  mkdirSync(iconsDst, { recursive: true });
  cpSync(iconsSrc, iconsDst, { recursive: true });
}

if (existsSync(outZip)) {
  rmSync(outZip);
}

// Package dist/ contents cleanly with forward-slash paths for DeskThing Server compatibility
const pyScript = `
import os, sys, zipfile
dist_dir, out_zip = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out_zip, 'w', zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk(dist_dir):
        for f in files:
            full = os.path.join(root, f)
            rel = os.path.relpath(full, dist_dir).replace('\\\\', '/')
            zf.write(full, rel)
print("Created", out_zip)
`;

let packaged = false;
for (const pyCmd of ["python3", "python"]) {
  const res = spawnSync(pyCmd, ["-c", pyScript, distDir, outZip], {
    stdio: "inherit",
  });
  if (res.status === 0) {
    packaged = true;
    break;
  }
}

if (!packaged && process.platform === "win32") {
  const psScript = `
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$distDir = '${distDir.replace(/'/g, "''")}'
$outZip = '${outZip.replace(/'/g, "''")}'
$zip = [System.IO.Compression.ZipFile]::Open($outZip, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  Get-ChildItem -Path $distDir -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($distDir.Length + 1).Replace('\\', '/')
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally {
  $zip.Dispose()
}
`;
  const psRes = spawnSync("powershell", ["-NoProfile", "-Command", psScript], {
    stdio: "inherit",
  });
  if (psRes.status === 0) {
    console.log("Created", outZip);
    packaged = true;
  }
}

if (!packaged) {
  console.error("Failed to package glint-deskthing.zip.");
  process.exit(1);
}
