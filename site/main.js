// Phone menu
const menuButton = document.getElementById("menuButton");
const navLinks = document.getElementById("navLinks");

function setMenu(open) {
  navLinks.classList.toggle("open", open);
  menuButton.setAttribute("aria-expanded", String(open));
}

menuButton.addEventListener("click", () => setMenu(!navLinks.classList.contains("open")));
navLinks.addEventListener("click", (e) => {
  if (e.target.closest("a")) setMenu(false);
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".nav")) setMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !navLinks.classList.contains("open")) return;
  setMenu(false);
  menuButton.focus();
});

// Detect visitor OS to highlight recommended download card
function detectOs() {
  const ua = navigator.userAgent.toLowerCase();
  // Glint isn't made for these. iPads say they're Macs, but Macs have no touchscreen.
  if (/iphone|ipad|ipod/.test(ua) || (ua.includes("mac") && navigator.maxTouchPoints > 1)) return null;
  if (ua.includes("android")) return "android";
  if (ua.includes("win")) return "windows";
  if (ua.includes("mac")) return "macos";
  if (ua.includes("linux")) return "linux";
  return null;
}

const currentOs = detectOs();
const recCard = document.querySelector(`.dl-card[data-platform="${currentOs}"]`);
if (recCard) recCard.classList.add("recommended");
const help = document.querySelector(`.install-help[data-platform="${currentOs}"]`);
if (help) help.open = true;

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
    const own = assets[link.dataset.mac];
    // Without an Apple Silicon file, those Macs can still run the Intel version through Apple's Rosetta
    const rosetta = !own && link.dataset.mac === "macArm" ? assets.macIntel : undefined;
    const asset = own || rosetta;
    link.setAttribute("href", asset?.browser_download_url || rel?.html_url || RELEASES_URL);
    link.textContent = rosetta
      ? `Apple Silicon ${rel.tag_name}, runs with Rosetta →`
      : asset
        ? `${link.dataset.label} ${rel.tag_name} →`
        : `${link.dataset.label}: see GitHub →`;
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
