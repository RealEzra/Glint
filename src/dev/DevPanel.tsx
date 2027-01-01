import { ExternalLink, X } from "lucide-react";
import { DevTools } from "@/dev/DevTools";
import { Small } from "@/dev/parts";
import { localSource } from "@/dev/source";
import { isAndroidRuntime } from "@/lib/runtime";

/** The dev tools at the side of Glint, or over it on a phone. */
export function DevPanel({ onClose }: { onClose: () => void }) {
  return (
    <aside aria-label="Dev tools" className="dev-panel fixed inset-y-0 right-0 z-[2147482000] border-l border-border pt-[var(--safe-top,0px)] pb-[var(--safe-bottom,0px)] shadow-2xl">
      <DevTools
        source={localSource}
        buttons={
          <>
            {!isAndroidRuntime() && (
              <Small aria-label="Open in its own window" title="Open in its own window" className="border-0 px-1.5" onClick={() => void localSource.ask("openWindow").then(onClose, (e) => console.warn("Dev tools window:", e))}><ExternalLink /></Small>
            )}
            <Small aria-label="Close dev tools" title="Close" className="border-0 px-1.5" onClick={onClose}><X /></Small>
          </>
        }
      />
    </aside>
  );
}
