import { HardDrive, Server } from "lucide-react";
import { cn } from "@/lib/utils";
import { type LibraryPage, useAppStore } from "@/store/appStore";
import { useServerStore } from "@/store/serverStore";

/** Switches between the files here and the music server. Hidden until one is connected. */
export function LibrarySource({ shown }: { shown: "computer" | "server" }) {
  const server = useServerStore((s) => s.server);
  const navigate = useAppStore((s) => s.navigate);
  if (!server) return null;

  const sources: { id: typeof shown; label: string; icon: typeof Server; page: LibraryPage }[] = [
    { id: "computer", label: "On this computer", icon: HardDrive, page: { kind: "songs" } },
    { id: "server", label: server.name, icon: Server, page: { kind: "server", page: { kind: "albums" } } },
  ];
  return (
    <div role="group" aria-label="Where to look for music" className="flex flex-wrap gap-2">
      {sources.map(({ id, label, icon: Icon, page }) => (
        <button
          key={id}
          type="button"
          aria-pressed={shown === id}
          onClick={() => shown !== id && navigate({ type: "library", page })}
          className={cn(
            "flex max-w-60 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium",
            shown === id ? "border-primary/40 bg-primary/15 text-foreground" : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Icon aria-hidden className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{label}</span>
        </button>
      ))}
    </div>
  );
}
