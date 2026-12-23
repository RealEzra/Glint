import { useMemo } from "react";
import { Heart } from "lucide-react";
import { useFavorites } from "@/components/library/useLibrary";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";

/** Heart for the song playing now. Hidden unless it comes from the library. */
export function FavoriteButton() {
  const path = usePlayerStore((s) => (s.localActive ? s.track?.queueUid : undefined));
  const tracks = useLibraryStore((s) => s.tracks);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const favorites = useFavorites();
  const track = useMemo(() => (path ? tracks.find((t) => t.path === path) : undefined), [tracks, path]);
  if (!track) return null;

  const saved = favorites.get(track.path);
  const label = saved ? "Remove from favorites" : "Add to favorites";
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      title={label}
      aria-label={label}
      aria-pressed={Boolean(saved)}
      className={cn("shrink-0", saved && "text-primary")}
      onClick={() => toggleFavorite(track, saved)}
    >
      <Heart className={cn("h-4 w-4", saved && "fill-current")} />
    </Button>
  );
}
