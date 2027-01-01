import { useRef, useState } from "react";
import { Star } from "lucide-react";
import { usePlayingRating, useRatings } from "@/components/library/useRatings";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MOST_STARS, starsText } from "@/lib/local/ratings";
import { cn } from "@/lib/utils";

const CHOICES = Array.from({ length: MOST_STARS }, (_, i) => MOST_STARS - i);

interface RateProps {
  /** 0 without stars. */
  stars: number;
  onRate: (stars: number) => void;
}

/** The choices in a menu. Typing a number jumps to it. */
function RatingItems({ stars, onRate }: RateProps) {
  return (
    <>
      <DropdownMenuRadioGroup value={String(stars)} onValueChange={(value) => onRate(Number(value))}>
        {CHOICES.map((n) => (
          <DropdownMenuRadioItem key={n} value={String(n)} textValue={starsText(n)} aria-label={starsText(n)}>
            <span aria-hidden className="flex gap-0.5">
              {CHOICES.map((_, i) => <Star key={i} className={i < n ? "fill-current text-primary" : "text-muted-foreground/40"} />)}
            </span>
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      {stars > 0 && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => onRate(0)}>Remove stars</DropdownMenuItem>
        </>
      )}
    </>
  );
}

export function RatingSubmenu({ stars, onRate }: RateProps) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Star className={cn(stars > 0 && "fill-current text-primary")} /> {stars > 0 ? starsText(stars) : "Rate this song"}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <RatingItems stars={stars} onRate={onRate} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/** The same submenu for the song that's playing. */
export function PlayingRatingSubmenu() {
  const playing = usePlayingRating();
  return playing && <RatingSubmenu stars={playing.stars} onRate={playing.rate} />;
}

/** The playing song's stars. Only there for people who rate songs. */
export function RatingButton() {
  const playing = usePlayingRating();
  const rated = useRatings();
  if (!playing || rated.size === 0) return null;
  const { stars, rate } = playing;
  const label = stars > 0 ? `Rated ${starsText(stars)}` : "Rate this song";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" title={label} aria-label={label} className={cn("shrink-0", stars > 0 && "w-auto gap-0.5 px-1.5 text-primary")}>
          <Star className={cn("h-4 w-4", stars > 0 && "fill-current")} />
          {stars > 0 && <span className="text-xs font-semibold tabular-nums">{stars}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" aria-label="Stars">
        <RatingItems stars={stars} onRate={rate} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Big stars for the Ambient player on phones. Stays on the song it was opened for. */
export function RatingDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const playing = usePlayingRating();
  return (
    <Dialog open={open && playing !== null} onOpenChange={(next) => !next && onClose()}>
      {open && playing && (
        <DialogContent className="max-w-xs">
          <Stars title={playing.track.title} artist={playing.track.artist} stars={playing.stars} onRate={playing.rate} onClose={onClose} />
        </DialogContent>
      )}
    </Dialog>
  );
}

function Stars({ title, artist, stars, onRate, onClose }: RateProps & { title: string; artist: string; onClose: () => void }) {
  // The song can change while this is open
  const [song] = useState({ title, artist, onRate });
  const [chosen, setChosen] = useState(stars);
  const group = useRef<HTMLDivElement | null>(null);
  const choose = (n: number) => {
    setChosen(n);
    song.onRate(n);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    const next = step ? Math.max(1, Math.min(MOST_STARS, chosen + step)) : /^[1-5]$/.test(e.key) ? Number(e.key) : 0;
    if (!next) return;
    e.preventDefault();
    choose(next);
    group.current?.querySelectorAll<HTMLElement>("[role=radio]")[next - 1]?.focus();
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle className="truncate pr-6">{song.title}</DialogTitle>
        <DialogDescription className="truncate">{song.artist}</DialogDescription>
      </DialogHeader>
      <div ref={group} role="radiogroup" aria-label="Stars" className="flex justify-between py-1" onKeyDown={onKeyDown}>
        {Array.from({ length: MOST_STARS }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={chosen === n}
            aria-label={starsText(n)}
            tabIndex={n === (chosen || 1) ? 0 : -1}
            onClick={() => {
              choose(n);
              onClose();
            }}
            className="cursor-pointer rounded-xl p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Star aria-hidden className={cn("h-8 w-8", n <= chosen ? "fill-current text-primary" : "text-muted-foreground/50")} />
          </button>
        ))}
      </div>
      {chosen > 0 && (
        <Button variant="ghost" size="sm" onClick={() => { choose(0); onClose(); }}>Remove stars</Button>
      )}
    </>
  );
}
