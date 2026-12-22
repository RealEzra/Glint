interface AssetFetcher {
  fetch(input: Request | URL | string): Promise<Response>;
}

interface Env {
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();

    // Canonicalize www.glintmedia.app -> glintmedia.app
    if (host === "www.glintmedia.app") {
      return Response.redirect(`https://glintmedia.app${url.pathname}${url.search}`, 301);
    }

    // Dynamic Tauri updater manifest proxy with two channels:
    //   - /latest.json or /updates/stable.json -> stable releases only
    //   - /updates/dev.json                    -> latest release including dev prereleases
    if (
      url.pathname === "/latest.json" ||
      url.pathname === "/updates/stable.json" ||
      url.pathname === "/updates/dev.json"
    ) {
      const includePrereleases = url.pathname === "/updates/dev.json";
      try {
        const apiRes = await fetch(
          "https://api.github.com/repos/RealEzra/Glint/releases?per_page=15",
          {
            headers: {
              "User-Agent": "glintmedia-updater-proxy",
              Accept: "application/vnd.github+json",
            },
          }
        );
        if (!apiRes.ok) {
          return new Response("Release manifest unavailable", { status: 502 });
        }
        const releases = (await apiRes.json()) as Array<{
          tag_name?: string;
          draft?: boolean;
          prerelease?: boolean;
          assets?: Array<{ name?: string; browser_download_url?: string }>;
        }>;
        const picked = releases.find(
          (r) =>
            !r.draft &&
            (includePrereleases || !r.prerelease) &&
            r.assets?.some((a) => a.name === "latest.json" && a.browser_download_url)
        );
        const manifestAsset = picked?.assets?.find((a) => a.name === "latest.json");
        if (!manifestAsset?.browser_download_url) {
          // Return 204 No Content so Tauri updater cleanly reports "already up to date" instead of erroring
          return new Response(null, { status: 204 });
        }
        const jsonRes = await fetch(manifestAsset.browser_download_url, {
          headers: { "User-Agent": "glintmedia-updater-proxy" },
        });
        if (!jsonRes.ok) {
          return new Response("Failed to fetch latest.json", { status: 502 });
        }
        let bodyText = await jsonRes.text();
        // Ensure manifest.version carries the full release SemVer tag (e.g. 0.1.0-dev.4)
        const tagVersion = picked?.tag_name?.replace(/^v/i, "").trim();
        if (tagVersion) {
          try {
            const parsed = JSON.parse(bodyText) as Record<string, unknown>;
            if (typeof parsed.version === "string" && parsed.version !== tagVersion) {
              parsed.version = tagVersion;
              bodyText = JSON.stringify(parsed);
            }
          } catch {
            // keep original bodyText if JSON parse fails
          }
        }
        return new Response(bodyText, {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=180",
            "Access-Control-Allow-Origin": "*",
          },
        });
      } catch {
        return new Response("Updater proxy error", { status: 502 });
      }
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
