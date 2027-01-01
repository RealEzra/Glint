import { PracticeTools } from "@/components/effects/Practice";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { practiceName } from "@/lib/effects/available";
import { usePlayerStore } from "@/store/playerStore";

/** The same tools as beside the lyrics on the Karaoke page, for everywhere else and for small windows. */
export function PracticeDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  // Glint can only change how its own songs sound
  const localActive = usePlayerStore((s) => s.localActive);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{practiceName(localActive)}</DialogTitle>
          <DialogDescription>{localActive ? "Learn a song part by part, slower or in another key." : "Play part of a song again and again."}</DialogDescription>
        </DialogHeader>
        <div className="pt-2"><PracticeTools /></div>
      </DialogContent>
    </Dialog>
  );
}
