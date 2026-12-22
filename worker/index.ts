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
