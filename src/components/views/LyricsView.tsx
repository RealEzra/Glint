import { useState } from "react";
import { Maximize2, PencilLine, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AmbientBackdrop } from "@/components/shared/AmbientBackdrop";
import { LyricCardDialog } from "@/components/shared/LyricCardDialog";
import { EditLyricsDialog } from "@/components/shared/EditLyricsDialog";
import { SongTiming } from "@/components/settings/LyricsTiming";
import { SyncedLyrics } from "@/components/shared/SyncedLyrics";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

export function LyricsView() {
  const track = usePlayerStore((s) => s.track);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const setAmbientOpen = useAppStore((s) => s.setAmbientOpen);
  const [cardOpen, setCardOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  return (
    <div className="relative min-h-full overflow-hidden">
      <AmbientBackdrop coverUrl={track?.coverUrl} isPlaying={isPlaying} className="fixed" />

      <div className="relative z-10 mx-auto max-w-3xl px-4 sm:px-6 py-6 sm:py-8">
        <div className="relative overflow-hidden rounded-3xl p-5 sm:p-8">
          <div aria-hidden className="glass-panel pointer-events-none absolute inset-0 rounded-3xl" />
          <div className="relative z-10">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">Lyrics</p>
                <h1 className="truncate text-xl sm:text-2xl font-bold tracking-tight">
                  {track?.title ?? "Nothing playing"}
                </h1>
                {track && <p className="truncate text-sm text-foreground/75">{track.artist}</p>}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {track && <SongTiming song={track} />}

                <Button variant="secondary" size="sm" className="rounded-full" onClick={() => setEditOpen(true)} disabled={!track}>
                  <PencilLine className="h-3.5 w-3.5" />
                  Change lyrics
                </Button>

                <Button variant="secondary" size="sm" className="rounded-full" onClick={() => setCardOpen(true)} disabled={!track}>
                  <Share2 className="h-3.5 w-3.5" />
                  Share card
                </Button>

                <Button variant="secondary" size="sm" className="rounded-full" onClick={() => setAmbientOpen(true)} disabled={!track}>
                  <Maximize2 className="h-3.5 w-3.5" />
                  Ambient player
                </Button>
              </div>
            </div>

            <SyncedLyrics onEdit={() => setEditOpen(true)} />
          </div>
        </div>
      </div>

      <LyricCardDialog open={cardOpen} onOpenChange={setCardOpen} />
      <EditLyricsDialog open={editOpen} onOpenChange={setEditOpen} />
    </div>
  );
}
