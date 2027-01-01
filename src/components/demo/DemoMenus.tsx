import { type ReactNode, useEffect, useState } from "react";
import { ChevronUp, Info, Languages, Lightbulb, ListMusic, MessageSquare, PartyPopper, Palette, RotateCcw, Server, Shapes, Wand2 } from "lucide-react";
import { TrackDetailsDialog } from "@/components/shared/TrackDetailsDialog";
import { YearReviewDialog } from "@/components/shared/YearReviewDialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Look } from "@/lib/looks";
import { useLookStore } from "@/store/lookStore";

type Gallery = typeof import("@/lib/demo/demoLooks");
type Actions = typeof import("@/lib/demo/demoTry");

const TRY: { icon: typeof Info; label: string; detail: string; run?: (a: Actions) => unknown; opens?: "details" | "year" }[] = [
  { icon: Shapes, label: "Make a visualizer", detail: "Start from Hyper Tunnel and take it apart", run: (a) => a.tryVisualizers() },
  { icon: Lightbulb, label: "Lights that follow the music", detail: "PC parts, LED strips and smart bulbs", run: (a) => a.tryLights() },
  { icon: Server, label: "Your music server", detail: "Songs from a server at home, in the library", run: (a) => a.tryServer() },
  { icon: MessageSquare, label: "Song requests from chat", detail: "Three viewers have asked for songs", run: (a) => a.tryRequests() },
  { icon: Languages, label: "Lyrics in another language", detail: "Latin letters and a translation under each line", run: (a) => a.tryTranslation() },
  { icon: ListMusic, label: "Song details", detail: "File format, key, tempo and credits", run: (a) => a.playForDetails(), opens: "details" },
  { icon: PartyPopper, label: "Year in review", detail: "A summary to save or share", opens: "year" },
];

function Menu({ icon: Icon, label, children }: { icon: typeof Info; label: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={label} title={label} className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1.5 sm:px-2.5 text-xs font-semibold text-white/75 transition-colors hover:bg-white/10 hover:text-white data-[state=open]:bg-white/15 data-[state=open]:text-white sm:px-3">
        <Icon className="h-3.5 w-3.5" />
        <span className="hidden min-[430px]:inline">{label}</span>
        <ChevronUp aria-hidden className="hidden h-3 w-3 opacity-60 sm:inline" />
      </DropdownMenuTrigger>
      <DropdownMenuContent data-demo-menu side="top" sideOffset={10} className="z-[80] max-h-[min(34rem,var(--radix-dropdown-menu-content-available-height))] w-80">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Ways into the features that people wouldn't find by themselves. `show` leaves the TV or device that's on screen. */
export function DemoMenus({ show }: { show: (where: "desktop" | "ambient") => void }) {
  const [gallery, setGallery] = useState<Gallery | null>(null);
  const [open, setOpen] = useState<"details" | "year" | null>(null);
  useEffect(() => void import("@/lib/demo/demoLooks").then(setGallery), []);

  const wear = (look: Look) => {
    useLookStore.getState().use(look);
    show("ambient");
  };
  const start = async ({ run, opens }: (typeof TRY)[number]) => {
    show("desktop");
    await run?.(await import("@/lib/demo/demoTry"));
    if (opens) setOpen(opens);
  };

  return (
    <>
      <span aria-hidden className="mx-0.5 h-4 w-px bg-white/15" />
      <Menu icon={Palette} label="Looks">
        {gallery?.GALLERY.map((look) => (
          <DropdownMenuItem key={look.name} onSelect={() => wear(look)}>
            <Palette className="text-muted-foreground" /> {look.name}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        {gallery && <DropdownMenuItem onSelect={() => wear(gallery.USUAL_LOOK)}><RotateCcw className="text-muted-foreground" /> {gallery.USUAL_LOOK.name}</DropdownMenuItem>}
      </Menu>
      <Menu icon={Wand2} label="Try">
        {TRY.map((item) => (
          <DropdownMenuItem key={item.label} onSelect={() => void start(item)}>
            <item.icon className="text-primary" />
            <span className="min-w-0"><span className="block font-medium">{item.label}</span><span className="block text-xs text-muted-foreground">{item.detail}</span></span>
          </DropdownMenuItem>
        ))}
      </Menu>
      <TrackDetailsDialog open={open === "details"} onOpenChange={(on) => setOpen(on ? "details" : null)} />
      {open === "year" && <YearReviewDialog onClose={() => setOpen(null)} />}
    </>
  );
}
