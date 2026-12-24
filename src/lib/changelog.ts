export interface ReleaseGroup {
  /** "New", "Improved" or "Fixed". Empty for text above the first heading. */
  title: string;
  items: string[];
}

export interface Release {
  /** Null while it's still being worked on. */
  version: string | null;
  date: string | null;
  groups: ReleaseGroup[];
}

/** Reads CHANGELOG.md. Newest first, like the file. */
export function parseChangelog(markdown: string): Release[] {
  const releases: Release[] = [];
  for (const line of markdown.split(/\r?\n/).map((l) => l.trim())) {
    const heading = line.match(/^## (?:Unreleased|v?(\d+\.\d+\.\d+\S*)(?:\s+-\s+(\d{4}-\d{2}-\d{2}))?)$/);
    if (heading) {
      releases.push({ version: heading[1] ?? null, date: heading[2] ?? null, groups: [] });
      continue;
    }
    const release = releases[releases.length - 1];
    if (!release || !line) continue;
    if (line.startsWith("### ")) {
      release.groups.push({ title: line.slice(4), items: [] });
      continue;
    }
    if (release.groups.length === 0) release.groups.push({ title: "", items: [] });
    release.groups[release.groups.length - 1].items.push(line.replace(/^- /, ""));
  }
  return releases;
}

const baseOf = (version: string) => version.split("-")[0];

/** Below 0 when `a` is older. Test versions count as the version they lead to. */
export function compareNumbers(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => baseOf(v).split(".").map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/**
 * The versions someone running `current` has. Test versions, and releases whose heading was forgotten,
 * show the unreleased changes as their own.
 */
export function releasesFor(all: Release[], current: string): Release[] {
  const named = all.some((r) => r.version === current || r.version === baseOf(current));
  return all
    .map((r) => (r.version === null && !named ? { ...r, version: current } : r))
    .filter((r) => r.version !== null && r.groups.length > 0 && compareNumbers(r.version, current) <= 0);
}

/**
 * What to show after an update. `last` is the version that ran before: null for a new install, or "unknown"
 * for versions that didn't keep track.
 */
export function whatsNew(all: Release[], last: string | null, current: string): Release[] {
  if (last === null || last === current) return [];
  const mine = releasesFor(all, current);
  if (last === "unknown") return mine.filter((r) => compareNumbers(r.version!, current) === 0);
  const wasTest = last.includes("-") && !current.includes("-");
  return mine.filter((r) => {
    const change = compareNumbers(r.version!, last);
    // From a test version to the finished one
    return change > 0 || (wasTest && change === 0);
  });
}

/** One version as Markdown, for the GitHub release. */
export function releaseMarkdown(release: Release): string {
  return release.groups
    .map((g) => (g.title ? `### ${g.title}\n${g.items.map((i) => `- ${i}`).join("\n")}` : g.items.join("\n\n")))
    .join("\n\n");
}
