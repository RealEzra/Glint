import { Suspense, useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DevHost } from "@/components/dev/DevHost";
import { Breakable } from "@/components/dev/devScreen";
import { Alone, ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { Messages } from "@/components/shared/Messages";
import { TapeTurn } from "@/components/tape/TapeTurn";
import { attachQueryCachePersistence, hydrateQueryCache } from "@/lib/cache/queryCachePersistence";
import { devEnabled } from "@/lib/dev/devState";
import { lazyPage } from "@/lib/lazyPage";
import { isCarThingSize, isDemoMode, isHandheld, isMiniWindow, isTauriRuntime } from "@/lib/runtime";
import { isTvBrowser } from "@/lib/tv";

// Each screen is loaded on its own, so the stream overlay in OBS doesn't bring all of Glint along
const MainShell = lazyPage(() => import("./MainShell").then((m) => m.MainShell));
const ObsMode = lazyPage(() => import("@/components/obs/ObsMode").then((m) => m.ObsMode));
const MiniMode = lazyPage(() => import("@/components/mini/MiniMode").then((m) => m.MiniMode));
const TvMode = lazyPage(() => import("@/components/tv/StandaloneTvMode").then((m) => m.StandaloneTvMode));
const DeskThingMode = lazyPage(() => import("@/components/deskthing/DeskThingMode").then((m) => m.DeskThingMode));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 1000 * 60 * 60 * 24 * 14,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

attachQueryCachePersistence(queryClient);

/** Viewers shouldn't see an error message on a stream, so the overlay goes away and comes back by itself. */
function ReloadSoon() {
  useEffect(() => {
    const timer = window.setTimeout(() => window.location.reload(), 5000);
    return () => window.clearTimeout(timer);
  }, []);
  return null;
}

function isMobileOrCarThingViewport(): boolean {
  if (isDemoMode()) return false;
  if (isCarThingSize(window.innerWidth, window.innerHeight)) return true;
  if (isTauriRuntime()) return false;
  return isHandheld(navigator.userAgent, navigator.maxTouchPoints) || window.innerWidth <= 900;
}

const DevWindow = lazyPage(() => import("@/dev/DevWindow").then((m) => m.DevWindow));

const SCREENS = { main: MainShell, obs: ObsMode, mini: MiniMode, tv: TvMode, deskthing: DeskThingMode, devtools: DevWindow };
type Mode = keyof typeof SCREENS;

/** What this window or browser shows. The standalone screens connect to players on this PC, so the demo shows its own versions instead. */
function modeFor(smallScreen: boolean): Mode {
  if (devEnabled() && new URLSearchParams(window.location.search).get("mode") === "devtools") return "devtools";
  if (isDemoMode()) return "main";
  if (isMiniWindow()) return "mini";
  const wanted = new URLSearchParams(window.location.search).get("mode") ?? (!isTauriRuntime() && isTvBrowser(navigator.userAgent) ? "tv" : smallScreen ? "deskthing" : "main");
  return Object.keys(SCREENS).includes(wanted) && wanted !== "devtools" ? (wanted as Mode) : "main";
}

/** The widget's window is see-through, so it stays empty until there's something to show, and so does the stream overlay. */
const Loading = ({ mode }: { mode: Mode }) =>
  mode === "mini" || mode === "obs" ? null : (
    <div className="flex h-full w-full items-center justify-center bg-background text-sm text-muted-foreground">
      Loading Glint...
    </div>
  );

export default function App() {
  const [ready, setReady] = useState(false);
  const [smallScreen, setSmallScreen] = useState(isMobileOrCarThingViewport);
  const mode = modeFor(smallScreen);
  const Screen = SCREENS[mode];

  useEffect(() => {
    const onResize = () => setSmallScreen(isMobileOrCarThingViewport());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    // An error comes back when the screen is drawn, where it can be shown
    void Promise.allSettled([hydrateQueryCache(queryClient), SCREENS[modeFor(isMobileOrCarThingViewport())].preload()]).then(() => setReady(true));
  }, []);

  if (!ready) return <Loading mode={mode} />;
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300}>
        <ErrorBoundary fallback={mode === "obs" ? <ReloadSoon /> : undefined}>
          <Breakable part="everything" />
          <Suspense fallback={<Loading mode={mode} />}><Screen /></Suspense>
        </ErrorBoundary>
        {mode !== "obs" && mode !== "devtools" && <Alone><Messages /></Alone>}
        <Alone><TapeTurn /></Alone>
        {mode !== "devtools" && <Alone><DevHost main={mode === "main"} /></Alone>}
      </TooltipProvider>
    </QueryClientProvider>
  );
}
