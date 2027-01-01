import changelog from "../../CHANGELOG.md?raw";
import { version as appVersion } from "../../package.json";
import { parseChangelog, releasesFor, whatsNew } from "@/lib/changelog";
import { isDemoMode, isMainWindow, isAndroidRuntime } from "@/lib/runtime";

const LAST_VERSION_KEY = "glint_last_version";

const all = parseChangelog(changelog);

export const allReleases = releasesFor(all, appVersion);

/** Read right away, before Glint saves anything that would make a new install look like an update. */
const lastVersion = (() => {
  try {
    const saved = localStorage.getItem(LAST_VERSION_KEY);
    if (saved) return saved;
    // Versions up to 0.3.1 didn't save theirs, but left other things behind
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).some((key) => key?.startsWith("glint_")) ? "unknown" : null;
  } catch {
    return null;
  }
})();

export function markVersionSeen() {
  try {
    localStorage.setItem(LAST_VERSION_KEY, appVersion);
  } catch {
    // Storage is full or blocked, so it shows again next time
  }
}

/** What changed since Glint last ran here. Empty in the web versions, which update by themselves. */
export const newReleases = !isDemoMode() && (isMainWindow() || isAndroidRuntime()) ? whatsNew(all, lastVersion, appVersion) : [];
