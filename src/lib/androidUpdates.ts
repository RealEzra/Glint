/** Looks for a newer Android app on GitHub. Glint only says so: people download and install it themselves. */

const API = "https://api.github.com/repos/RealEzra/Glint/releases";
const APK = "glint-android.apk";
const STATE_KEY = "glint_android_updates";
const TIMEOUT_MS = 15_000;
export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

export type UpdateChannel = "stable" | "dev";

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

/** Below 0 when `a` is older, by the rules of semver.org: 0.4.0-dev.2, 0.4.0-dev.10, 0.4.0. Null if either isn't a version. */
export function compareVersions(a: string, b: string): number | null {
  const [x, y] = [a.match(VERSION), b.match(VERSION)];
  if (!x || !y) return null;
  for (const i of [1, 2, 3]) if (x[i] !== y[i]) return Number(x[i]) - Number(y[i]);
  if (!x[4] || !y[4]) return Number(!x[4]) - Number(!y[4]);
  const [p, q] = [x[4].split("."), y[4].split(".")];
  for (let i = 0; i < Math.min(p.length, q.length); i++) {
    if (p[i] === q[i]) continue;
    const [m, n] = [p[i], q[i]].map((part) => (/^\d+$/.test(part) ? Number(part) : null));
    if (m !== null && n !== null) return m - n;
    // Numbers come before words
    if (m !== null || n !== null) return m !== null ? -1 : 1;
    return p[i] < q[i] ? -1 : 1;
  }
  return p.length - q.length;
}

interface GitHubRelease {
  tag_name?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: { name?: unknown }[];
}

/** The newest version with an Android app. A release fills up as its builds finish, so the app can come later. */
export function newestVersion(releases: unknown, channel: UpdateChannel): string | null {
  let newest: string | null = null;
  for (const release of (Array.isArray(releases) ? releases : [releases]) as (GitHubRelease | null)[]) {
    if (!release || release.draft || typeof release.tag_name !== "string" || !VERSION.test(release.tag_name)) continue;
    const version = release.tag_name.replace(/^v/, "");
    if (channel === "stable" && (release.prerelease || version.includes("-"))) continue;
    if (!Array.isArray(release.assets) || !release.assets.some((a) => a?.name === APK)) continue;
    if (!newest || compareVersions(version, newest)! > 0) newest = version;
  }
  return newest;
}

export const releasePage = (version: string) => `https://github.com/RealEzra/Glint/releases/tag/v${encodeURIComponent(version)}`;

interface Saved {
  /** For each channel, when GitHub last answered and the newest version then. */
  checks: Partial<Record<UpdateChannel, { at: number; version: string | null }>>;
  dismissed: string | null;
}

function load(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(STATE_KEY) ?? "null") as Partial<Saved> | null;
    return { checks: saved?.checks ?? {}, dismissed: saved?.dismissed ?? null };
  } catch {
    return { checks: {}, dismissed: null };
  }
}

function save(change: Partial<Saved>) {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify({ ...load(), ...change }));
  } catch {
    // Storage is full or blocked, so it asks again next time
  }
}

/** The version found last time, if it's newer than this one. */
export function knownUpdate(channel: UpdateChannel, current: string): string | null {
  const version = load().checks[channel]?.version;
  return version && (compareVersions(version, current) ?? 0) > 0 ? version : null;
}

export const isDismissed = (version: string) => load().dismissed === version;
export const dismissUpdate = (version: string) => save({ dismissed: version });

export function isCheckDue(channel: UpdateChannel, now = Date.now()): boolean {
  const at = load().checks[channel]?.at;
  // A time in the future means the clock was changed
  return typeof at !== "number" || at > now || now - at >= CHECK_EVERY_MS;
}

/** Asks GitHub for the newest version. Throws when there's no answer. */
export async function checkForAndroidUpdate(channel: UpdateChannel, now = Date.now()): Promise<void> {
  // GitHub never counts test versions as the latest one
  const res = await fetch(channel === "stable" ? `${API}/latest` : `${API}?per_page=10`, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const before = load();
  // An error is an answer too, so a busy GitHub isn't asked again until tomorrow
  const version = res.ok ? newestVersion(await res.json(), channel) : (before.checks[channel]?.version ?? null);
  save({ checks: { ...before.checks, [channel]: { at: now, version } } });
  if (!res.ok) throw new Error(`GitHub answered with an error (${res.status}).`);
}
