import { useEffect, useState } from "react";

const IDLE_MS = 5000;
/** After a tap wakes the controls, they ignore input this long so the same tap can't press one. */
const WAKE_MS = 400;

export type ControlsState = "shown" | "hidden" | "waking";

/** Hides controls after a while without any input. They stay while `enabled` is false. */
export function useIdleControls(enabled: boolean): ControlsState {
  const [state, setState] = useState<ControlsState>("shown");

  useEffect(() => {
    if (!enabled) {
      setState("shown");
      return;
    }
    let hidden = false;
    let idleTimer = 0;
    let wakeTimer = 0;
    const hideLater = () => {
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        hidden = true;
        setState("hidden");
      }, IDLE_MS);
    };
    const wake = (e: Event) => {
      if (hidden) {
        hidden = false;
        window.clearTimeout(wakeTimer);
        if (e instanceof PointerEvent && e.pointerType !== "mouse") {
          setState("waking");
          wakeTimer = window.setTimeout(() => setState("shown"), WAKE_MS);
        } else {
          setState("shown");
        }
      }
      hideLater();
    };
    hideLater();
    const events = ["pointermove", "pointerdown", "wheel", "keydown", "focusin"] as const;
    for (const name of events) window.addEventListener(name, wake, { passive: true });
    return () => {
      window.clearTimeout(idleTimer);
      window.clearTimeout(wakeTimer);
      for (const name of events) window.removeEventListener(name, wake);
    };
  }, [enabled]);

  return state;
}
