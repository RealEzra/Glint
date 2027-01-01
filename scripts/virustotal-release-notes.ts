import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseChangelog, releaseMarkdown, releasesFor } from "../src/lib/changelog";

const VT_BASE = "https://www.virustotal.com/api/v3";
const FREE_TIER_DELAY_MS = 16_000; // 4 req/min safe pacing

interface Args {
  tag: string;
  dir: string;
  out: string;
}

function parseArgs(): Args {
  const argv = process.argv.slice(2);
  let tag = "latest";
  let dir = "release-assets";
  let out = "release-notes.md";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--tag" && argv[i + 1]) tag = argv[++i];
    else if (argv[i] === "--dir" && argv[i + 1]) dir = argv[++i];
    else if (argv[i] === "--out" && argv[i + 1]) out = argv[++i];
  }
  return { tag, dir, out };
}

/** This version's part of CHANGELOG.md. */
function changes(tag: string): string[] {
  const version = tag.replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+/.test(version)) return [];
  const all = parseChangelog(readFileSync(join(import.meta.dir, "../CHANGELOG.md"), "utf8"));
  const release = releasesFor(all, version).find((r) => r.version === version || r.version === version.split("-")[0]);
  return release ? [releaseMarkdown(release), ""] : [];
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function sha256File(filePath: string): string {
  const buf = readFileSync(filePath);
  return createHash("sha256").update(buf).digest("hex");
}

function shouldScan(filename: string): boolean {
  const lower = filename.toLowerCase();
  if (
    lower.endsWith(".sig") ||
    lower === "latest.json" ||
    lower.endsWith(".txt") ||
    lower.endsWith(".sha256") ||
    lower.endsWith(".md")
  ) {
    return false;
  }
  return (
    lower.endsWith(".exe") ||
    lower.endsWith(".msi") ||
    lower.endsWith(".dmg") ||
    lower.endsWith(".appimage") ||
    lower.endsWith(".deb") ||
    lower.endsWith(".rpm") ||
    lower.endsWith(".apk") ||
    lower.endsWith(".zip") ||
    lower.endsWith(".tar.gz")
  );
}

interface VtStats {
  malicious: number;
  suspicious: number;
  harmless: number;
  undetected: number;
}

function summarizeStats(stats: VtStats | null): string {
  if (!stats) return "Pending analysis";
  const total = stats.malicious + stats.suspicious + stats.harmless + stats.undetected;
  if (total === 0) return "Pending analysis";
  const flagged = stats.malicious + stats.suspicious;
  if (flagged === 0) return `✅ 0 / ${total} detections`;
  return `⚠️ ${flagged} / ${total} detections`;
}

let lastVtCallAt = 0;

async function vtFetch(
  url: string,
  apiKey: string,
  init: RequestInit = {}
): Promise<Response> {
  const elapsed = Date.now() - lastVtCallAt;
  if (lastVtCallAt > 0 && elapsed < FREE_TIER_DELAY_MS) {
    await sleep(FREE_TIER_DELAY_MS - elapsed);
  }
  lastVtCallAt = Date.now();
  return fetch(url, {
    ...init,
    headers: {
      "x-apikey": apiKey,
      ...(init.headers ?? {}),
    },
  });
}

async function lookupReport(sha256: string, apiKey: string): Promise<VtStats | null> {
  const res = await vtFetch(`${VT_BASE}/files/${sha256}`, apiKey);
  if (res.status === 404) return null;
  if (!res.ok) return null;
  const data = (await res.json()) as {
    data?: { attributes?: { last_analysis_stats?: VtStats } };
  };
  return data?.data?.attributes?.last_analysis_stats ?? null;
}

async function uploadToVirusTotal(filePath: string, sizeBytes: number, apiKey: string): Promise<string | null> {
  let uploadUrl = `${VT_BASE}/files`;
  if (sizeBytes > 32 * 1024 * 1024) {
    const urlRes = await vtFetch(`${VT_BASE}/files/upload_url`, apiKey);
    if (!urlRes.ok) return null;
    const urlData = (await urlRes.json()) as { data?: string };
    if (!urlData.data) return null;
    uploadUrl = urlData.data;
  }

  const buf = readFileSync(filePath);
  const form = new FormData();
  form.append("file", new Blob([buf]), basename(filePath));

  const res = await vtFetch(uploadUrl, apiKey, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    console.warn(`VirusTotal upload failed for ${basename(filePath)} (${res.status})`);
    return null;
  }
  const data = (await res.json()) as { data?: { id?: string } };
  return data?.data?.id ?? null;
}

async function pollAnalysis(analysisId: string, apiKey: string): Promise<VtStats | null> {
  const res = await vtFetch(`${VT_BASE}/analyses/${analysisId}`, apiKey);
  if (!res.ok) return null;
  const data = (await res.json()) as {
    data?: { attributes?: { status?: string; stats?: VtStats } };
  };
  if (data?.data?.attributes?.status === "completed") {
    return data.data.attributes.stats ?? null;
  }
  return null;
}

async function main() {
  const { tag, dir, out } = parseArgs();
  const apiKey = (process.env.VIRUSTOTAL_API_KEY || "").trim();

  let entries: string[] = [];
  try {
    entries = readdirSync(dir)
      .filter((f) => shouldScan(f))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    entries = [];
  }

  interface Row {
    name: string;
    size: string;
    sha256: string;
    reportUrl: string;
    status: string;
    analysisId?: string;
  }

  const rows: Row[] = [];

  for (const name of entries) {
    const fullPath = join(dir, name);
    const stat = statSync(fullPath);
    if (!stat.isFile()) continue;

    const sha256 = sha256File(fullPath);
    const reportUrl = `https://www.virustotal.com/gui/file/${sha256}`;
    const row: Row = {
      name,
      size: formatBytes(stat.size),
      sha256,
      reportUrl,
      status: apiKey ? "Scanning..." : "Check on VirusTotal",
    };

    if (apiKey) {
      try {
        console.log(`Checking VirusTotal for ${name} (${sha256.slice(0, 12)}...)`);
        const existing = await lookupReport(sha256, apiKey);
        if (existing) {
          row.status = summarizeStats(existing);
        } else {
          console.log(`Uploading ${name} (${row.size}) to VirusTotal...`);
          const analysisId = await uploadToVirusTotal(fullPath, stat.size, apiKey);
          if (analysisId) {
            row.analysisId = analysisId;
            row.status = "Queued on VirusTotal";
          } else {
            row.status = "Upload skipped";
          }
        }
      } catch (err) {
        console.warn(`VirusTotal error for ${name}:`, err);
        row.status = "Check on VirusTotal";
      }
    }

    rows.push(row);
  }

  // Give queued analyses a brief window to finish and poll results once
  const pending = rows.filter((r) => r.analysisId);
  if (apiKey && pending.length > 0) {
    console.log(`Waiting 30s for ${pending.length} VirusTotal analysis job(s)...`);
    await sleep(30_000);
    for (const row of pending) {
      if (!row.analysisId) continue;
      try {
        const stats = await pollAnalysis(row.analysisId, apiKey);
        if (stats) {
          row.status = summarizeStats(stats);
        }
      } catch {
        // leave as queued with direct link
      }
    }
  }

  const lines: string[] = [
    `## Glint ${tag}`,
    "",
    "> [!NOTE]",
    "> Glint is still in early development. Some platform builds or features may not work as expected — please report any issues you run into on GitHub.",
    "",
    "Media player for desktop and phone — [glintmedia.app](https://glintmedia.app) · [Live Web Demo](https://demo.glintmedia.app)",
    "",
    ...changes(tag),
    "### Security Scans & SHA-256 Checksums",
    "",
  ];

  if (rows.length === 0) {
    lines.push("_No binary release artifacts found to scan._");
  } else {
    lines.push("| File | Size | SHA-256 | VirusTotal |");
    lines.push("| --- | ---: | --- | --- |");
    for (const r of rows) {
      lines.push(
        `| \`${r.name}\` | ${r.size} | \`${r.sha256}\` | [${r.status}](${r.reportUrl}) |`
      );
    }
  }

  lines.push("");
  if (!apiKey) {
    lines.push(
      "_Tip: Add a `VIRUSTOTAL_API_KEY` repository secret to automatically upload artifacts and display live detection counts here._"
    );
  }

  const markdown = lines.join("\n") + "\n";
  writeFileSync(out, markdown, "utf8");
  console.log(`Wrote release notes to ${out} (${rows.length} artifacts).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
