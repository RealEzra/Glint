import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { useDevPanel } from "@/components/dev/devPanelStore";
import { devEnabled, usesTestData } from "@/lib/dev/devState";
import { endAllSimulations, simulations, subscribeSimulations } from "@/lib/dev/simulating";
import { lazyPage } from "@/lib/lazyPage";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";

// Every release has the dev tools, but only loads them when they're on
const DevPanel = lazyPage(() => import("@/dev/DevPanel").then((m) => m.DevPanel));

/** Ctrl+Shift+D, or ⌘⇧D. */
const opensPanel = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === "KeyD";

/** What Glint does when someone presses or focuses something must not happen for the dev tools, such as closing a dialog. */
const KEPT_IN = ["pointerdown", "mousedown", "click", "focusin", "focusout", "keydown", "keyup", "wheel", "touchstart"];

/** A place outside of Glint's own page, so the tools stay there when a page breaks or a dialog covers it. */
function makePlace() {
  const outer = document.createElement("div");
  outer.dataset.glintDev = "";
  const inner = outer.appendChild(document.createElement("div"));
  for (const type of KEPT_IN) outer.addEventListener(type, (e) => !(e instanceof KeyboardEvent && opensPanel(e)) && e.stopPropagation());
  return { outer, inner };
}

/** Made-up plays come after the real start, or they'd be read twice. */
const historyReady = () =>
  new Promise<void>((done) => {
    if (useExtrasStore.getState().historyLoaded) return done();
    const stop = useExtrasStore.subscribe((s) => {
      if (!s.historyLoaded) return;
      stop();
      done();
    });
  });

/** The dev tools next to Glint, and what says that something isn't real. Only for windows that show Glint itself. */
export function DevHost({ main }: { main: boolean }) {
  return devEnabled() ? main ? <MainWindow /> : <OtherWindow /> : null;
}

/** The widget and the TV window only pass on what happens in them. */
function OtherWindow() {
  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    void import("@/dev/windows").then((m) => {
      if (!gone) stop = m.passOnEntries();
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, []);
  return null;
}

function MainWindow() {
  const { open, setOpen } = useDevPanel();
  const [place] = useState(makePlace);

  useEffect(() => {
    document.body.append(place.outer);
    return () => place.outer.remove();
  }, [place]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!opensPanel(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const panel = useDevPanel.getState();
      panel.setOpen(!panel.open);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // Other windows ask this one, also while the panel is closed
  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    void import("@/dev/windows").then((m) => {
      if (!gone) stop = m.answerWindows();
    });
    if (usesTestData()) void Promise.all([import("@/dev/scenarios"), useLibraryStore.getState().init(), historyReady()]).then(([m]) => m.restoreScenario()).catch((e) => console.error("Made-up data:", e));
    return () => {
      gone = true;
      stop?.();
    };
  }, []);

  // Glint makes room, and what covers the window only covers Glint
  useEffect(() => {
    document.documentElement.toggleAttribute("data-dev-panel", open);
    window.dispatchEvent(new Event("resize"));
  }, [open]);

  return createPortal(
    <>
      <Badges onOpen={() => setOpen(true)} />
      {open && (
        <ErrorBoundary onClose={() => setOpen(false)}>
          <Suspense><DevPanel onClose={() => setOpen(false)} /></Suspense>
        </ErrorBoundary>
      )}
    </>,
    place.inner
  );
}

/** Nobody should mistake made-up things for their own. */
function Badges({ onOpen }: { onOpen: () => void }) {
  const active = useSyncExternalStore(subscribeSimulations, simulations);
  if (!usesTestData() && active.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[var(--safe-top,0px)] z-[2147483000] flex justify-center gap-1 text-[10px] leading-none font-semibold text-black">
      {usesTestData() && (
        <button type="button" onClick={onOpen} className="pointer-events-auto cursor-pointer rounded-b-md bg-amber-400 px-2 pt-0.5 pb-1 shadow">
          Test data
        </button>
      )}
      {active.length > 0 && (
        <span role="status" className="pointer-events-auto flex items-center gap-2 rounded-b-md bg-fuchsia-300 pt-0.5 pr-1 pb-1 pl-2 shadow">
          <button type="button" onClick={onOpen} className="max-w-56 cursor-pointer truncate">Simulating: {active.map((s) => s.name).join(", ")}</button>
          <button type="button" onClick={endAllSimulations} className="cursor-pointer rounded bg-black/80 px-1.5 py-0.5 text-white">Stop</button>
        </span>
      )}
    </div>
  );
}
