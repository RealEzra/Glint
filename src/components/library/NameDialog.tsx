import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

interface NameDialogProps {
  title: string;
  /** What the name is for. */
  field?: string;
  initial?: string;
  action: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
  /** More to choose, below the name. */
  children?: ReactNode;
}

/** Asks for a name. Mount it only while it's open. */
export function NameDialog({ title, field = "Playlist name", initial = "", action, onSubmit, onClose, children }: NameDialogProps) {
  const [name, setName] = useState(initial);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            onSubmit(name.trim());
            onClose();
          }}
        >
          <Input autoFocus value={name} maxLength={100} aria-label={field} placeholder={field} onChange={(e) => setName(e.target.value)} />
          {children}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
            <Button type="submit" size="sm" disabled={!name.trim()}>{action}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
