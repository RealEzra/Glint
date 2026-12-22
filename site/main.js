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

// Fetch latest GitHub release (including dev prereleases) to wire direct download buttons
async function loadLatestRelease() {
  const subtitle = document.getElementById("releaseSubtitle");
  const badge = document.getElementById("releaseBadge");
  const heroBtn = document.getElementById("heroDownloadBtn");
  try {
    const res = await fetch("https://api.github.com/repos/RealEzra/Glint/releases?per_page=1");
    if (!res.ok) throw new Error("GitHub API unavailable");
    const releases = await res.json();
    const rel = Array.isArray(releases) ? releases[0] : null;
    if (!rel) {
      if (subtitle) subtitle.textContent = "Check GitHub Releases for the latest builds.";
      return;
    }

    const tag = rel.tag_name || "Latest";
    if (badge) badge.textContent = `${tag}${rel.prerelease ? " · Dev Release" : ""}`;
    if (subtitle) {
      subtitle.textContent = `Latest release: ${tag} — direct downloads from GitHub Releases.`;
    }

    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const pick = (fn) => assets.find((a) => fn(String(a.name || "").toLowerCase()));

    const map = {
      windows: pick((n) => n.endsWith("-setup.exe") || n.endsWith(".exe")) || pick((n) => n.endsWith(".msi")),
      macos: pick((n) => n.endsWith(".dmg")),
      linux: pick((n) => n.endsWith(".appimage")) || pick((n) => n.endsWith(".deb")),
      android: pick((n) => n.endsWith(".apk")),
      deskthing: pick((n) => n.includes("deskthing") && n.endsWith(".zip")),
    };

    for (const [platform, asset] of Object.entries(map)) {
      const card = document.querySelector(`.dl-card[data-platform="${platform}"]`);
      if (card && asset && asset.browser_download_url) {
        card.setAttribute("href", asset.browser_download_url);
        const cta = card.querySelector(".dl-cta");
        if (cta) cta.textContent = `Download ${tag} →`;
      }
    }

    const osAsset = map[currentOs];
    if (heroBtn && osAsset && osAsset.browser_download_url) {
      heroBtn.setAttribute("href", osAsset.browser_download_url);
      heroBtn.textContent = `Download for ${currentOs[0].toUpperCase() + currentOs.slice(1)} (${tag})`;
    }
  } catch {
    if (subtitle) subtitle.textContent = "Download the latest builds directly from GitHub Releases.";
  }
}

loadLatestRelease();
