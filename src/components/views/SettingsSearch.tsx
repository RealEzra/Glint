import { useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { isAndroidRuntime } from "@/lib/runtime";
import { searchSettings, type SettingsEntry } from "@/lib/settingsIndex";
import type { SettingsTab } from "@/store/appStore";

const TAB_NAMES: Record<SettingsTab, string> = {
  general: "General", soloist: "Soloist", obs: "OBS Widget", deskthing: "DeskThing",
};

/** Opens any collapsed section around a setting, scrolls to it and points it out. */
function revealSetting(id: string) {
  const label = document.getElementById(id);
  if (!label) return;
  for (let el = label.closest("details"); el; el = el.parentElement?.closest("details") ?? null) el.open = true;
  const still = document.documentElement.dataset.reduceMotion === "true";
  label.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
  label.classList.add("setting-found");
  window.setTimeout(() => label.classList.remove("setting-found"), 2500);
  label.tabIndex = -1;
  label.focus({ preventScroll: true });
}

export function SettingsSearch({ onOpenTab }: { onOpenTab: (tab: SettingsTab) => void }) {
  const [query, setQuery] = useState("");
  const isAndroid = isAndroidRuntime();
  const results = searchSettings(query, isAndroid ? "android" : "desktop").slice(0, 8);

  const open = (entry: SettingsEntry) => {
    setQuery("");
    onOpenTab(entry.tab);
    // The tab's content appears on the next render
    if (entry.id) window.setTimeout(() => revealSetting(entry.id!), 60);
  };

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (results[0]) open(results[0]);
      }}
      onKeyDown={(e) => e.key === "Escape" && setQuery("")}
    >
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input aria-label="Search settings" placeholder="Search settings" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
      </div>
      {query.trim() && (
        <div className="mt-2 rounded-xl border bg-card p-1.5">
          {results.map((entry) => (
            <button
              key={entry.label}
              type="button"
              onClick={() => open(entry)}
              className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
            >
              {entry.label}
              {!isAndroid && <span className="text-xs text-muted-foreground">{TAB_NAMES[entry.tab]}</span>}
            </button>
          ))}
          {results.length === 0 && <p role="status" className="px-3 py-2 text-sm text-muted-foreground">No settings match “{query.trim()}”.</p>}
        </div>
      )}
    </form>
  );
}
