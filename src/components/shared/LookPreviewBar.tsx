import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { isCovered } from "@/lib/playerKeys";
import { sceneParts } from "@/lib/scene";
import { useLookStore } from "@/store/lookStore";

/** While a look is only being tried: use it, or go back to how things were. It stays clear of the buttons at the bottom and the panel on the right. */
export function LookPreviewBar() {
  const { trying, keep, goBack } = useLookStore();
  useEffect(() => {
    if (!trying) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // An open dialog, menu or player panel closes first
      if (isCovered() || document.querySelector(".theme-morph-panel[data-open='true']")) return;
      e.preventDefault();
      e.stopPropagation();
      goBack();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [trying, goBack]);

  if (!trying) return null;
  const { name, author, scene } = trying.look;
  const parts = sceneParts(scene);
  return (
    <div className="fixed inset-x-0 top-[calc(4rem+var(--safe-top,0px))] z-[75] flex justify-center px-4 md:max-xl:justify-start">
      <div role="region" aria-label="Look preview" className="solid-panel flex max-w-full items-center gap-3 rounded-2xl py-2 pl-4 pr-2 shadow-2xl">
        <p role="status" className="min-w-0 truncate text-sm">
          <strong className="font-semibold">{name}</strong>
          {author && <span className="text-muted-foreground"> by {author}</span>}
          {parts && <span className="block truncate text-xs text-muted-foreground">Sets your {parts} too</span>}
        </p>
        <div className="flex shrink-0 gap-1">
          <Button variant="ghost" size="sm" onClick={goBack}>Go back</Button>
          <Button size="sm" autoFocus onClick={keep}>Use this look</Button>
        </div>
      </div>
    </div>
  );
}
