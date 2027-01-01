import { forgetModules } from "./freshModules";

/**
 * Stand-ins for what the app's own stores need at their start: a main window whose commands go to `invoke`, and an empty
 * page. Import the stores only after this. Returns a function that puts everything back.
 */
export function fakeApp(invoke: (command: string, args: never) => Promise<unknown>, fakes: Record<string, unknown> = {}, saved = new Map<string, string>()): () => void {
  forgetModules();
  const label = { label: "main", windowLabel: "main" };
  const window = Object.assign(new EventTarget(), {
    setTimeout, clearTimeout, setInterval, clearInterval,
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    location: { search: "", hash: "", pathname: "/", hostname: "localhost", href: "http://localhost/" },
    __TAURI_INTERNALS__: { invoke, transformCallback: () => 0, metadata: { currentWindow: label, currentWebview: label } },
    __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
  });
  const root = { classList: { toggle: () => {}, add: () => {}, remove: () => {} }, dataset: {}, style: { setProperty: () => {}, removeProperty: () => {}, getPropertyValue: () => "" } };
  const all: Record<string, unknown> = {
    window,
    document: Object.assign(new EventTarget(), { hidden: false, documentElement: root }),
    localStorage: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v), removeItem: (k: string) => saved.delete(k) },
    ...fakes,
  };
  const real = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries(all)) {
    real.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  return () => {
    forgetModules();
    for (const [key, old] of real) {
      if (old) Object.defineProperty(globalThis, key, old);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  };
}
