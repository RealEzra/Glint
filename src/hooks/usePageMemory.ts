import { useLayoutEffect, type RefObject } from "react";
import type { RouteView, SettingsTab } from "@/store/appStore";

interface PageMemory {
  scrollTop?: number;
  /** What was typed in the library's search. */
  query?: string;
  /** The page of Settings that was shown when the address had none. */
  settingsTab?: SettingsTab;
}

/** Every step in the history has its own route object, so the same page can be remembered more than once. */
const pages = new WeakMap<RouteView, PageMemory>();

export const recallPage = (route: RouteView): PageMemory | undefined => pages.get(route);
export const rememberPage = (route: RouteView, part: PageMemory) => void pages.set(route, { ...pages.get(route), ...part });

/** How long a page may take to grow back to where it was, such as while lists load. */
const SETTLE_MS = 1500;

/** Starts new pages at the top, and returns to the same place after going back or forward. */
export function useScrollMemory(areaRef: RefObject<HTMLElement | null>, route: RouteView) {
  useLayoutEffect(() => {
    const viewport = areaRef.current?.querySelector<HTMLElement>("[data-radix-scroll-area-viewport]");
    const content = viewport?.firstElementChild;
    if (!viewport || !content) return;

    const target = recallPage(route)?.scrollTop ?? 0;
    let settling = true;
    const restore = () => {
      if (!settling) return;
      viewport.scrollTop = target;
      if (Math.abs(viewport.scrollTop - target) <= 1) settle();
    };
    const settle = () => {
      settling = false;
      grown.disconnect();
    };
    const save = () => {
      // Until the page is tall enough, its position isn't one anybody picked
      if (!settling) rememberPage(route, { scrollTop: viewport.scrollTop });
    };
    const grown = new ResizeObserver(restore);
    grown.observe(content);
    restore();

    const timer = window.setTimeout(settle, SETTLE_MS);
    // Someone who scrolls or clicks meanwhile isn't pulled back
    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const name of inputs) viewport.addEventListener(name, settle, { passive: true });
    viewport.addEventListener("scroll", save, { passive: true });
    return () => {
      settle();
      window.clearTimeout(timer);
      for (const name of inputs) viewport.removeEventListener(name, settle);
      viewport.removeEventListener("scroll", save);
    };
  }, [areaRef, route]);
}
