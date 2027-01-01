import { Heart } from "lucide-react";
import { usePlayingFavorite } from "@/components/library/usePlayingFavorite";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Heart for the song playing now. Hidden unless it comes from the library. */
export function FavoriteButton() {
  const favorite = usePlayingFavorite();
  if (!favorite) return null;

  const { saved, toggle } = favorite;
  const label = saved ? "Remove from favorites" : "Add to favorites";
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      title={label}
      aria-label={label}
      aria-pressed={saved}
      className={cn("shrink-0", saved && "text-primary")}
      onClick={toggle}
    >
      <Heart className={cn("h-4 w-4", saved && "fill-current")} />
    </Button>
  );
}
