import { createPortal } from "react-dom";
import { LookAheadAnywhere } from "@/components/effects/LookAhead";
import { useBuildPhase } from "@/hooks/useBuildPhase";

/** The edges of the window glow more and more during a build-up, on every page. One soft ring goes out with the drop. */
export function BuildGlow() {
  const ref = useBuildPhase<HTMLDivElement>();
  return createPortal(<><div ref={ref} aria-hidden className="fx-build-glow" /><LookAheadAnywhere /></>, document.body);
}
