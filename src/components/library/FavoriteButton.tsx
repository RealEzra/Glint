import { Heart } from "lucide-react";
import { usePlayingFavorite } from "@/components/library/usePlayingFavorite";
import { useHeartStars } from "@/components/party/HeartStars";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { usePlayerStore } from "@/store/playerStore";

/** Heart for the song playing now. Hidden unless it comes from the library. */
export function FavoriteButton() {
  const favorite = usePlayingFavorite();
  const song = usePlayerStore((s) => s.track?.queueUid);
  const { pressed, stars } = useHeartStars(song, favorite?.saved ?? false);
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
      className={cn("relative shrink-0", saved && "text-primary")}
      onClick={() => {
        pressed();
        toggle();
      }}
    >
      <Heart className={cn("h-4 w-4", saved && "fill-current")} />
      {stars}
    </Button>
  );
}
