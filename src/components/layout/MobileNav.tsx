import { BarChart3, Home, Library, Mic2, Settings } from "lucide-react";
import { canPlayLocal } from "@/lib/runtime";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";

export function MobileNav() {
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);

  const items = [
    { label: "Home", icon: Home, active: route.type === "home", onClick: () => navigate({ type: "home" }) },
    { label: "Lyrics", icon: Mic2, active: route.type === "lyrics", onClick: () => navigate({ type: "lyrics" }) },
    ...(canPlayLocal()
      ? [{ label: "Library", icon: Library, active: route.type === "library", onClick: () => navigate({ type: "library" }) }]
      : []),
    { label: "Stats", icon: BarChart3, active: route.type === "stats", onClick: () => navigate({ type: "stats" }) },
    {
      label: "Settings",
      icon: Settings,
      active: route.type === "settings" || route.type === "obs" || route.type === "deskthing",
      onClick: () => navigate({ type: "settings" }),
    },
  ];

  return (
    <nav aria-label="Main" className="relative z-10 flex md:hidden shrink-0 items-center justify-around border-t bg-card/95 py-1.5 pb-[max(0.375rem,var(--safe-bottom))]">
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          onClick={item.onClick}
          aria-current={item.active ? "page" : undefined}
          className={cn(
            "flex flex-col items-center gap-0.5 px-2.5 py-1 text-xs font-medium cursor-pointer",
            item.active ? "text-primary" : "text-muted-foreground"
          )}
        >
          <item.icon className="h-5 w-5" />
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
}
