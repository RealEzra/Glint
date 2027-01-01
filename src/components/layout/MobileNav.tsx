import { useEffect, useState } from "react";
import { BarChart3, Home, Library, Lightbulb, type LucideIcon, Menu, Mic2, PictureInPicture2, Settings, SlidersVertical, Sparkles, Tv, Users } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { LIGHT_MODE_LABELS, useLightsToggle } from "@/hooks/useLightsToggle";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { canPlayLocal, isAndroidRuntime } from "@/lib/runtime";
import { cn } from "@/lib/utils";
import { type RouteView, useAppStore } from "@/store/appStore";

interface Page {
  label: string;
  desc?: string;
  icon: LucideIcon;
  to: RouteView;
}

const TABS: Page[] = [
  { label: "Home", icon: Home, to: { type: "home" } },
  { label: "Karaoke", icon: Mic2, to: { type: "lyrics" } },
];
const LIBRARY_TABS: Page[] = [
  { label: "Library", icon: Library, to: { type: "library" } },
  { label: "For you", icon: Sparkles, to: { type: "foryou" } },
];
/** Pages without room for a tab of their own. */
const MORE: Page[] = [
  { label: "Studio", desc: "Meters and sound tools", icon: SlidersVertical, to: { type: "studio" } },
  { label: "Jam", desc: "Listen with friends", icon: Users, to: { type: "jam" } },
  { label: "Stats", desc: "What you listened to", icon: BarChart3, to: { type: "stats" } },
  { label: "Settings", desc: "Looks, sound and devices", icon: Settings, to: { type: "settings" } },
];

const OVERLAY: Page = { label: "Stream overlay", desc: "What's playing, for OBS", icon: Tv, to: { type: "obs" } };

const ROW = "flex w-full cursor-pointer items-center gap-4 rounded-xl px-3 py-3 text-left hover:bg-accent/60";

/** What the sidebar has besides pages, for narrow windows on a computer. */
function DesktopRows({ onDone }: { onDone: () => void }) {
  const setMiniMode = useAppStore((s) => s.setMiniMode);
  const { lights, busy, toggle } = useLightsToggle();
  return (
    <>
      <li>
        <button
          type="button"
          onClick={() => {
            onDone();
            setMiniMode(true);
          }}
          className={ROW}
        >
          <PictureInPicture2 aria-hidden className="h-5 w-5 shrink-0" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold">Mini widget</span>
            <span className="block truncate text-xs text-muted-foreground">A small player on your desktop</span>
          </span>
        </button>
      </li>
      {lights && (
        <li>
          <button type="button" aria-pressed={lights.enabled} disabled={busy} onClick={() => void toggle()} className={cn(ROW, lights.enabled && "bg-primary/10 text-primary")}>
            <Lightbulb aria-hidden className="h-5 w-5 shrink-0" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold">Lights</span>
              <span className="block truncate text-xs text-muted-foreground">{lights.enabled ? `On · ${LIGHT_MODE_LABELS[lights.mode]}` : "Off"}</span>
            </span>
          </button>
        </li>
      )}
    </>
  );
}

export function MobileNav() {
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);
  const [moreOpen, setMoreOpen] = useState(false);
  // On computers the stream overlay has a row of its own. Other screens are part of Settings.
  const more = isAndroidRuntime() ? MORE : [...MORE, OVERLAY];
  const shown = route.type === "deskthing" || (route.type === "obs" && isAndroidRuntime()) ? "settings" : route.type === "decks" ? "studio" : route.type;
  // The sidebar takes over in wider windows
  const wide = useMediaQuery("(min-width: 768px)");
  useEffect(() => {
    if (wide) setMoreOpen(false);
  }, [wide]);
  const tabs = canPlayLocal() ? [...TABS, ...LIBRARY_TABS] : TABS;

  const tabClass = (active: boolean) =>
    cn("flex min-w-0 flex-col items-center gap-0.5 px-2.5 py-1 text-xs font-medium cursor-pointer", active ? "text-primary" : "text-muted-foreground");

  return (
    <nav aria-label="Main" className="relative z-10 flex md:hidden shrink-0 items-center justify-around border-t bg-card/95 py-1.5 pb-[max(0.375rem,var(--safe-bottom))]">
      {tabs.map((item) => (
        <button
          key={item.label}
          type="button"
          onClick={() => navigate(item.to)}
          aria-current={shown === item.to.type ? "page" : undefined}
          className={tabClass(shown === item.to.type)}
        >
          <item.icon className="h-5 w-5" />
          <span>{item.label}</span>
        </button>
      ))}
      <button type="button" aria-haspopup="dialog" aria-expanded={moreOpen} onClick={() => setMoreOpen(true)} className={tabClass(more.some((p) => p.to.type === shown))}>
        <Menu className="h-5 w-5" />
        <span>More</span>
      </button>

      <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
        <DialogContent className="max-w-md gap-3" aria-describedby={undefined}>
          <DialogTitle>More</DialogTitle>
          <ul className="-mx-2">
            {more.map((item) => {
              const active = shown === item.to.type;
              return (
                <li key={item.label}>
                  <button
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => {
                      setMoreOpen(false);
                      navigate(item.to);
                    }}
                    className={cn(ROW, active && "bg-primary/10 text-primary")}
                  >
                    <item.icon aria-hidden className="h-5 w-5 shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{item.label}</span>
                      <span className="block truncate text-xs text-muted-foreground">{item.desc}</span>
                    </span>
                  </button>
                </li>
              );
            })}
            {!isAndroidRuntime() && <DesktopRows onDone={() => setMoreOpen(false)} />}
          </ul>
        </DialogContent>
      </Dialog>
    </nav>
  );
}
