import { BarChart3, Home, Mic2, Settings } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";

export function MobileNav() {
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);

  const items = [
    { label: "Home", icon: Home, active: route.type === "home", onClick: () => navigate({ type: "home" }) },
    { label: "Lyrics", icon: Mic2, active: route.type === "lyrics", onClick: () => navigate({ type: "lyrics" }) },
    { label: "Stats", icon: BarChart3, active: route.type === "stats", onClick: () => navigate({ type: "stats" }) },
    {
      label: "Settings",
      icon: Settings,
      active: route.type === "settings" || route.type === "obs" || route.type === "deskthing",
      onClick: () => navigate({ type: "settings" }),
    },
  ];

  return (
    <nav className="flex md:hidden shrink-0 items-center justify-around border-t bg-card/95 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          onClick={item.onClick}
          className={cn(
            "flex flex-col items-center gap-0.5 px-2.5 py-1 text-[11px] font-medium cursor-pointer",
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
