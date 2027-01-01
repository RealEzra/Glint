import { Check, Maximize2 } from "lucide-react";
import deepSpace from "@/assets/looks/deep-space.webp";
import fillTheWindow from "@/assets/looks/fill-the-window.webp";
import livingRoomVinyl from "@/assets/looks/living-room-vinyl.webp";
import neonDrive from "@/assets/looks/neon-drive.webp";
import paperAndInk from "@/assets/looks/paper-and-ink.webp";
import softFocus from "@/assets/looks/soft-focus.webp";
import { Button } from "@/components/ui/button";
import { type Look, LOOK_USUAL, lookFrom, sameLook } from "@/lib/looks";
import { STARTER_LOOKS } from "@/lib/starterLooks";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useLookStore } from "@/store/lookStore";

interface Choice {
  look: Look;
  about: string;
  picture: string;
}

const starter = (id: string, about: string, picture: string): Choice[] =>
  STARTER_LOOKS.filter((l) => l.id === id).map((look) => ({ look, about, picture }));

/** Far apart from each other, so one of them is likely to be close to what someone wants. */
const CHOICES: Choice[] = [
  { look: { name: "Fill the window", settings: { ...LOOK_USUAL, widgetLayout: "stage" } }, about: "Album colors and lyrics, edge to edge", picture: fillTheWindow },
  ...starter("starter-soft-focus", "Big cover, gentle waves", softFocus),
  ...starter("starter-deep-space", "A small player among the stars", deepSpace),
  ...starter("starter-living-room-vinyl", "A spinning record, warm light", livingRoomVinyl),
  ...starter("starter-neon-drive", "Bright pink and blue", neonDrive),
  ...starter("starter-paper-and-ink", "Black on white, nothing extra", paperAndInk),
];

/** A few looks to start with, shown as the Ambient player really looks in them. Picking one uses it right away. */
export function LookPicker() {
  const use = useLookStore((s) => s.use);
  const setAmbientOpen = useAppStore((s) => s.setAmbientOpen);
  // The whole store, so that the check mark follows every setting in a look, also after undoing
  const current = lookFrom(useAppStore(), "Now");
  const chosen = CHOICES.find((c) => sameLook(c.look, current));

  return (
    <div className="space-y-3 border-t border-border/60 pt-4">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div>
          <h3 className="text-sm font-semibold">Pick a look</h3>
          <p className="text-xs text-muted-foreground">Only if you like. There are more in Settings, under Appearance.</p>
        </div>
        {chosen && (
          <Button size="sm" className="rounded-full" onClick={() => setAmbientOpen(true)}>
            <Maximize2 /> Open the Ambient player
          </Button>
        )}
      </div>
      <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1 pt-1 sm:grid sm:grid-cols-3 sm:overflow-visible lg:grid-cols-6">
        {CHOICES.map(({ look, about, picture }) => {
          const inUse = look === chosen?.look;
          return (
            <button
              key={look.name}
              type="button"
              aria-pressed={inUse}
              onClick={() => !inUse && use(look)}
              className="group flex w-40 shrink-0 cursor-pointer snap-start flex-col justify-start text-left focus-visible:outline-none sm:w-auto"
            >
              <span
                className={cn(
                  "relative block aspect-[8/5] w-full overflow-hidden rounded-lg ring-1 ring-border transition-shadow group-hover:ring-2 group-hover:ring-primary/60 group-focus-visible:ring-2 group-focus-visible:ring-ring",
                  inUse && "ring-2 ring-primary group-hover:ring-primary"
                )}
              >
                <img src={picture} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                {inUse && (
                  <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Check className="h-3 w-3" />
                  </span>
                )}
              </span>
              <span className="mt-1.5 block max-w-full truncate text-sm font-medium">{look.name}</span>
              <span className="block text-xs text-muted-foreground">{about}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
