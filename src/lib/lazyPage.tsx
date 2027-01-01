import { type ComponentType, lazy, useState } from "react";

/** A page that's only loaded when it's needed. Once it's there, it opens without a gap. */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> & { preload: () => Promise<unknown> } {
  let ready: ComponentType<P> | null = null;
  let loading: Promise<ComponentType<P>> | null = null;
  const get = () =>
    (loading ??= load().then(
      (page) => (ready = page),
      (err) => {
        // Trying again later may work, such as after the connection was gone
        loading = null;
        throw err;
      }
    ));
  const Lazy = lazy(async () => ({ default: await get() }));
  function Page(props: P) {
    // Decided once, or a page would start over when the loading ends
    const [Shown] = useState<ComponentType<P>>(() => ready ?? Lazy);
    return <Shown {...props} />;
  }
  return Object.assign(Page, { preload: get });
}

/** Loads pages one after another while nothing else happens, so the first visit to each is quick. */
export function preloadWhenIdle(pages: { preload: () => Promise<unknown> }[], afterMs: number): () => void {
  let stopped = false;
  const idle = (run: () => void) => (window.requestIdleCallback ? window.requestIdleCallback(run, { timeout: 2000 }) : window.setTimeout(run, 200));
  const next = ([page, ...rest]: typeof pages) => {
    if (stopped || !page) return;
    idle(() => void page.preload().catch(() => {}).then(() => next(rest)));
  };
  const timer = window.setTimeout(() => next(pages), afterMs);
  return () => {
    stopped = true;
    window.clearTimeout(timer);
  };
}
