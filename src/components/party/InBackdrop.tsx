import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";

/** The backdrop of the Ambient player, a TV or the phone player. Its bloom sits two levels below it. */
const findBackdrop = () => document.querySelector(":is(.ambient-shell, .web-player) .backdrop-bloom")?.parentElement?.parentElement ?? null;

/** Puts something right above the Ambient player's background, behind everything else in it. Only for while it's open. */
export function InBackdrop({ children }: { children: ReactNode }) {
  const [backdrop, setBackdrop] = useState<Element | null>(null);
  useEffect(() => {
    let frame = 0;
    // The player shows up a moment after it opens, and turning a phone swaps it for another one
    const look = () => {
      const found = findBackdrop();
      setBackdrop(found);
      frame = found ? 0 : window.requestAnimationFrame(look);
    };
    const onResize = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(look);
    };
    look();
    window.addEventListener("resize", onResize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
    };
  }, []);
  return backdrop && createPortal(children, backdrop);
}
