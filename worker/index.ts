import { answerBpm, type BpmEnv } from "./bpm";
import { answerJam, type JamEnv } from "./jam";

export { JamObject } from "./jam";

interface AssetFetcher {
  fetch(input: Request | URL | string): Promise<Response>;
}

interface Env extends BpmEnv, JamEnv {
  ASSETS: AssetFetcher;
}

function isStaticAssetPath(pathname: string): boolean {
  return /\.[a-zA-Z0-9]{2,8}$/.test(pathname);
}

async function fetchAsset(env: Env, url: URL, request: Request, assetPath: string): Promise<Response> {
  const assetUrl = new URL(assetPath, url.origin);
  return env.ASSETS.fetch(
    new Request(assetUrl.toString(), {
      method: request.method === "HEAD" ? "HEAD" : "GET",
      headers: request.headers,
    })
  );
}

const RELEASES = "https://github.com/RealEzra/Glint/releases";

/** Release versions in GitHub's feed, newest first. Test versions have a dash, like 0.3.0-dev.1. */
export function versionsInFeed(feed: string, includeTests: boolean): string[] {
  const found = [...feed.matchAll(/\/releases\/tag\/v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)"/g)].map((m) => m[1]);
  const versions = [...new Set(found)].filter((v) => includeTests || !v.includes("-"));
  const byNumber = new Intl.Collator("en", { numeric: true });
  return versions.sort((a, b) => {
    const [aBase, aTest] = a.split(/-(.*)/);
    const [bBase, bTest] = b.split(/-(.*)/);
    if (aBase !== bBase) return byNumber.compare(bBase, aBase);
    if (!aTest || !bTest) return aTest ? 1 : -1;
    return byNumber.compare(bTest, aTest);
  });
}

/**
 * The newest release's update file. Uses GitHub's public pages, because its API allows only a few requests an hour
 * from each address, and this one is shared with other sites.
 */
async function updateManifest(includeTests: boolean): Promise<string | null> {
  const get = (address: string) =>
    fetch(address, { headers: { "User-Agent": "glintmedia-updater-proxy" }, cf: { cacheTtl: 180 } } as RequestInit);
  try {
    const feed = await get(`${RELEASES}.atom`);
    const versions = feed.ok ? versionsInFeed(await feed.text(), includeTests) : [];
    // The newest one has no update file until its first build finishes
    for (const version of versions.slice(0, 4)) {
      const res = await get(`${RELEASES}/download/v${version}/latest.json`);
      if (!res.ok) continue;
      // Builds can carry the plain version, so the release's own one wins
      return JSON.stringify({ ...((await res.json()) as object), version });
    }
    const latest = await get(`${RELEASES}/latest/download/latest.json`);
    return latest.ok ? await latest.text() : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: { waitUntil(work: Promise<unknown>): void }): Promise<Response> {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();

    // Canonicalize www.glintmedia.app -> glintmedia.app
    if (host === "www.glintmedia.app") {
      return Response.redirect(`https://glintmedia.app${url.pathname}${url.search}`, 301);
    }

    if (url.pathname === "/api/bpm") {
      const { default: cache } = caches as unknown as { default: Cache };
      return answerBpm(request, env, cache, (work) => ctx.waitUntil(work));
    }

    if (url.pathname === "/api/jam" || url.pathname.startsWith("/api/jam/")) return answerJam(request, env);

    // Dynamic Tauri updater manifest proxy with two channels:
    //   - /latest.json or /updates/stable.json -> stable releases only
    //   - /updates/dev.json                    -> latest release including dev prereleases
    if (
      url.pathname === "/latest.json" ||
      url.pathname === "/updates/stable.json" ||
      url.pathname === "/updates/dev.json"
    ) {
      const manifest = await updateManifest(url.pathname === "/updates/dev.json");
      if (!manifest) return new Response("Release manifest unavailable", { status: 502 });
      return new Response(manifest, {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=180",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }

    // Serve interactive Web Demo on demo.glintmedia.app (or any demo.* subdomain)
    if (host === "demo.glintmedia.app" || host.startsWith("demo.")) {
      const targetPath =
        url.pathname === "/" || !isStaticAssetPath(url.pathname)
          ? "/demo/index.html"
          : `/demo${url.pathname}`;
      const res = await fetchAsset(env, url, request, targetPath);
      if (res.status === 404 && !isStaticAssetPath(url.pathname)) {
        return fetchAsset(env, url, request, "/demo/index.html");
      }
      return res;
    }

    // Also allow /demo/ on workers.dev preview URLs
    if (url.pathname === "/demo") {
      return Response.redirect(`${url.origin}/demo/`, 302);
    }
    if (url.pathname.startsWith("/demo/")) {
      const sub =
        url.pathname === "/demo/" || !isStaticAssetPath(url.pathname)
          ? "/demo/index.html"
          : url.pathname;
      const res = await fetchAsset(env, url, request, sub);
      if (res.status === 404 && !isStaticAssetPath(url.pathname)) {
        return fetchAsset(env, url, request, "/demo/index.html");
      }
      return res;
    }

    // The gallery's address has no .html. Browsers keep the look after the # when they're sent on.
    if (url.pathname === "/looks.html" || url.pathname === "/looks/") {
      return Response.redirect(`${url.origin}/looks${url.search}`, 301);
    }
    if (url.pathname === "/looks") return fetchAsset(env, url, request, "/landing/looks.html");

    // Links to a Jam. The page reads the code from the address itself.
    if (url.pathname === "/jam" || url.pathname.startsWith("/jam/")) return fetchAsset(env, url, request, "/landing/jam.html");

    // Default: serve landing page on glintmedia.app
    const landingPath =
      url.pathname === "/" || !isStaticAssetPath(url.pathname)
        ? "/landing/index.html"
        : `/landing${url.pathname}`;
    const res = await fetchAsset(env, url, request, landingPath);
    if (res.status === 404 && !isStaticAssetPath(url.pathname)) {
      return fetchAsset(env, url, request, "/landing/index.html");
    }
    return res;
  },
};
