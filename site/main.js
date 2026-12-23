// Interactive accent swatch switcher
const swatches = document.querySelectorAll(".swatch");
swatches.forEach((btn) => {
  btn.addEventListener("click", () => {
    const hex = btn.getAttribute("data-accent") || "#1db954";
    swatches.forEach((s) => s.classList.remove("active"));
    btn.classList.add("active");
    document.documentElement.style.setProperty("--accent", hex);
    document.documentElement.style.setProperty("--accent-soft", hexToRgba(hex, 0.24));
  });
});

function hexToRgba(hex, alpha) {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 29;
  const g = parseInt(clean.slice(2, 4), 16) || 185;
  const b = parseInt(clean.slice(4, 6), 16) || 84;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Animated spectrum bars on hero preview card
const barsWrap = document.getElementById("previewBars");
if (barsWrap) {
  const barCount = 24;
  const spans = [];
  for (let i = 0; i < barCount; i++) {
    const s = document.createElement("span");
    s.style.height = "24%";
    barsWrap.appendChild(s);
    spans.push(s);
  }
  let t = 0;
  setInterval(() => {
    t += 0.22;
    spans.forEach((s, i) => {
      const mirror = Math.abs(i - (barCount - 1) / 2) / (barCount / 2);
      const val =
        22 +
        Math.max(0, 1 - mirror * 0.7) *
          (34 + Math.sin(t + i * 0.55) * 22 + Math.cos(t * 1.7 - i * 0.35) * 18);
      s.style.height = `${Math.min(100, Math.max(12, Math.round(val)))}%`;
    });
  }, 150);
}

// Detect visitor OS to highlight recommended download card
function detectOs() {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("android")) return "android";
  if (ua.includes("win")) return "windows";
  if (ua.includes("mac")) return "macos";
  if (ua.includes("linux")) return "linux";
  return "windows";
}

const currentOs = detectOs();
const recCard = document.querySelector(`.dl-card[data-platform="${currentOs}"]`);
if (recCard) recCard.classList.add("recommended");

// Year in footer
const yearEl = document.getElementById("year");
if (yearEl) yearEl.textContent = String(new Date().getFullYear());

// Downloads come from the newest stable release or the newest dev (prerelease) build
const RELEASES_URL = "https://github.com/RealEzra/Glint/releases";
const channelButtons = document.querySelectorAll(".channel-btn");
const releases = { stable: null, dev: null };
let channel = "stable";

function pickAssets(rel) {
  const assets = rel && Array.isArray(rel.assets) ? rel.assets : [];
  const pick = (fn) => assets.find((a) => fn(String(a.name || "").toLowerCase()));
  return {
    windows: pick((n) => n.endsWith(".exe")) || pick((n) => n.endsWith(".msi")),
    macArm: pick((n) => n.endsWith("aarch64.dmg")),
    macIntel: pick((n) => n.endsWith("x64.dmg")),
    linux: pick((n) => n.endsWith(".appimage")) || pick((n) => n.endsWith(".deb")),
    android: pick((n) => n.endsWith(".apk")),
    deskthing: pick((n) => n.includes("deskthing") && n.endsWith(".zip")),
  };
}

function showChannel() {
  const rel = releases[channel];
  channelButtons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.channel === channel)));

  const subtitle = document.getElementById("releaseSubtitle");
  if (subtitle) {
    subtitle.textContent = rel
      ? `Latest ${channel} release: ${rel.tag_name}`
      : "Get the latest builds from GitHub Releases.";
  }

  const note = document.getElementById("channelNote");
  if (note) {
    const { stable, dev } = releases;
    const devIsOlder = stable && dev && new Date(dev.published_at) < new Date(stable.published_at);
    note.textContent =
      channel === "stable"
        ? "Recommended for most people."
        : `Early builds with new features. They may have more bugs.${
            devIsOlder ? ` Stable ${stable.tag_name} is newer right now.` : ""
          }`;
  }

  // A release can be missing a file, for example while it's still building, so link to its page instead
  const assets = pickAssets(rel);
  document.querySelectorAll("[data-mac]").forEach((link) => {
    const asset = assets[link.dataset.mac];
    link.setAttribute("href", asset?.browser_download_url || rel?.html_url || RELEASES_URL);
    link.textContent = asset ? `${link.dataset.label} ${rel.tag_name} →` : `${link.dataset.label}: see GitHub →`;
  });
  for (const [platform, asset] of Object.entries(assets)) {
    const card = document.querySelector(`.dl-card[data-platform="${platform}"]`);
    if (!card) continue;
    card.setAttribute("href", asset?.browser_download_url || rel?.html_url || RELEASES_URL);
    const cta = card.querySelector(".dl-cta");
    if (cta) cta.textContent = asset ? `Download ${rel.tag_name} →` : "View on GitHub →";
  }
}

channelButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    channel = btn.dataset.channel;
    showChannel();
  });
});

async function loadReleases() {
  try {
    const res = await fetch("https://api.github.com/repos/RealEzra/Glint/releases?per_page=30");
    if (!res.ok) throw new Error("GitHub API unavailable");
    const list = await res.json();
    releases.stable = list.find((r) => !r.draft && !r.prerelease) || null;
    releases.dev = list.find((r) => !r.draft && r.prerelease) || null;
  } catch {
    // The cards still link to GitHub Releases
  }
  showChannel();

  const stable = releases.stable;
  if (!stable) return;
  const badge = document.getElementById("releaseBadge");
  if (badge) badge.textContent = stable.tag_name;
  const heroBtn = document.getElementById("heroDownloadBtn");
  // Browsers don't say which chip a Mac has, so Mac visitors choose in the download section
  if (heroBtn && currentOs === "macos") {
    heroBtn.textContent = `Download for macOS (${stable.tag_name})`;
    return;
  }
  const asset = pickAssets(stable)[currentOs];
  if (heroBtn && asset) {
    const osName = { windows: "Windows", linux: "Linux", android: "Android" }[currentOs];
    heroBtn.setAttribute("href", asset.browser_download_url);
    heroBtn.textContent = `Download for ${osName} (${stable.tag_name})`;
  }
}

loadReleases();
