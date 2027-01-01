import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface ConfirmDialogProps {
  title: string;
  description: string;
  action: string;
  /** Something is lost for good. The button is red only then. */
  permanent?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  /** Something to do first, such as saving a backup. */
  children?: ReactNode;
}

/** Asks before something that's hard to take back. When it can be undone, do it and offer that instead. Mount it only while it's open. */
export function ConfirmDialog({ title, description, action, permanent, onConfirm, onClose, children }: ConfirmDialogProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="leading-tight">{title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">{description}</DialogDescription>
        </DialogHeader>
        {children}
        <div className="flex justify-end gap-2">
          <Button autoFocus variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button
            variant={permanent ? "destructive" : "default"}
            size="sm"
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {action}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
