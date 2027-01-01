import { useId, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useOwnSound } from "@/hooks/useOwnSound";
import { revealSoon } from "@/lib/revealSetting";
import { isAndroidRuntime } from "@/lib/runtime";
import { searchSettings, settingsPage, type SettingsEntry } from "@/lib/settingsIndex";
import { cn } from "@/lib/utils";
import { type SettingsTab, useAppStore } from "@/store/appStore";

const MOST = 8;

/** Finds a setting on any page. The results lie over the page, so nothing moves while typing. */
export function SettingsSearch({ onOpenTab }: { onOpenTab: (tab: SettingsTab) => void }) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const playsOwnSongs = useOwnSound();
  const foundParty = useAppStore((s) => s.partyFound);
  const results = searchSettings(query, isAndroidRuntime() ? "android" : "desktop", playsOwnSongs, foundParty).slice(0, MOST);
  const typed = query.trim() !== "";
  const optionId = (i: number) => `${listId}-${i}`;

  const open = (entry: SettingsEntry) => {
    setQuery("");
    onOpenTab(entry.tab);
    if (entry.id) revealSoon(entry.id, { near: entry.near });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape" && typed) {
      e.preventDefault();
      setQuery("");
    } else if (e.key === "Enter" && results[at]) {
      e.preventDefault();
      open(results[at]);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && results.length > 0) {
      e.preventDefault();
      setAt((at + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
    }
  };

  return (
    <div role="search" className="relative z-20" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setQuery("")}>
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        role="combobox"
        aria-label="Search settings"
        aria-expanded={typed}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={results[at] ? optionId(at) : undefined}
        autoComplete="off"
        placeholder="Search settings"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setAt(0);
        }}
        onKeyDown={onKeyDown}
        className="pl-9"
      />
      {typed && (
        <div className="solid-panel absolute left-0 top-full mt-2 w-full overflow-hidden rounded-xl p-1 shadow-xl lg:w-96">
          <div id={listId} role="listbox" aria-label="Results">
            {results.map((entry, i) => {
              const { group, name } = settingsPage(entry.tab);
              return (
                <button
                  key={`${entry.tab} ${entry.label}`}
                  id={optionId(i)}
                  type="button"
                  role="option"
                  aria-selected={i === at}
                  tabIndex={-1}
                  // Safari doesn't focus buttons, so the list would close before the click
                  onMouseDown={(e) => e.preventDefault()}
                  onPointerMove={() => setAt(i)}
                  onClick={() => open(entry)}
                  className={cn("block w-full cursor-pointer rounded-lg px-3 py-2 text-left", i === at && "bg-accent")}
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-sm font-medium">{entry.label}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{group} › {name}</span>
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{entry.desc}</span>
                </button>
              );
            })}
          </div>
          <p role="status" className={cn("px-3 py-2 text-sm text-muted-foreground", results.length > 0 && "sr-only")}>
            {results.length === 0 ? "No settings match." : `${results.length} ${results.length === 1 ? "result" : "results"}`}
          </p>
        </div>
      )}
    </div>
  );
}
