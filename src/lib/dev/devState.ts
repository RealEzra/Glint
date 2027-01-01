/** Whether Glint's dev tools are on. devtools.rs decides in the app, MainActivity.kt on Android, and index.html notes it. */
export interface DevState {
  enabled: boolean;
  /** Glint uses the second set of data. The real one is out of reach until the next start. */
  testData: boolean;
  /** `tauri dev` or a debug build. */
  development?: boolean;
  reset?: { from: string; id: number } | null;
}

declare global {
  interface Window {
    __GLINT_DEV__?: DevState;
  }
}

const OFF: DevState = { enabled: false, testData: false };

/** Decided once: what's on can only change with a restart. */
const state: DevState = (() => {
  if (typeof window === "undefined") return OFF;
  if (window.__GLINT_DEV__?.enabled) return window.__GLINT_DEV__;
  // The dev server, such as for the demo on this computer. Releases are built without it, and Bun says it in tests too.
  const env = (import.meta as unknown as { env?: { DEV?: boolean; MODE?: string } }).env;
  return env?.DEV && env.MODE !== "test" ? { enabled: true, testData: false, development: true } : OFF;
})();

export const devState = (): DevState => state;
export const devEnabled = (): boolean => state.enabled;
export const usesTestData = (): boolean => state.testData;
