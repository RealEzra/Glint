import { Fragment, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Release } from "@/lib/changelog";
import { allReleases, markVersionSeen, newReleases } from "@/lib/whatsNew";
import { useAppStore } from "@/store/appStore";

/** Shows what changed, once after each update. */
export function WhatsNew() {
  const [open, setOpen] = useState(newReleases.length > 0);
  // The Ambient player may be on a stand or a second screen, so wait until it's closed
  const ambientOpen = useAppStore((s) => s.ambientOpen);
  const waiting = open && ambientOpen;

  useEffect(() => {
    if (!open) markVersionSeen();
  }, [open]);

  if (!open || waiting) return null;
  return <ChangelogDialog title="What's new in Glint" releases={newReleases} onClose={() => setOpen(false)} />;
}

/** Every version so far. Mount it only while it's open. */
export function FullChangelog({ onClose }: { onClose: () => void }) {
  return <ChangelogDialog title="Changelog" releases={allReleases} onClose={onClose} />;
}

function ChangelogDialog({ title, releases, onClose }: { title: string; releases: Release[]; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] w-[calc(100%-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] rounded-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">Changes in each version of Glint</DialogDescription>
        </DialogHeader>
        <div tabIndex={0} role="region" aria-label="Changes" className="-mx-2 space-y-8 overflow-y-auto px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {releases.map((release) => <ReleaseNotes key={release.version} release={release} />)}
        </div>
        <div className="flex justify-end">
          <Button autoFocus size="sm" onClick={onClose}>Done</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ReleaseNotes({ release }: { release: Release }) {
  // Noon, so the day stays the same in every time zone
  const date = release.date && new Date(`${release.date}T12:00:00`).toLocaleDateString(undefined, { dateStyle: "long" });
  return (
    <section className="space-y-4">
      <div className="flex items-baseline justify-between gap-3 border-b border-border/60 pb-2">
        <h3 className="font-semibold">Version {release.version}</h3>
        {date && <span className="text-xs text-muted-foreground">{date}</span>}
      </div>
      {release.groups.map((group) =>
        group.title ? (
          <div key={group.title} className="space-y-2">
            <h4 className="text-sm font-semibold text-primary">{group.title}</h4>
            <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground marker:text-muted-foreground/50">
              {group.items.map((item) => <li key={item}><Inline text={item} /></li>)}
            </ul>
          </div>
        ) : (
          group.items.map((item) => <p key={item} className="text-sm text-muted-foreground"><Inline text={item} /></p>)
        )
      )}
    </section>
  );
}

/** The bold and code marks the changelog uses. */
function Inline({ text }: { text: string }) {
  return text.split(/(\*\*.+?\*\*|`.+?`)/).map((part, i) =>
    part.startsWith("**") ? (
      <strong key={i} className="font-medium text-foreground">{part.slice(2, -2)}</strong>
    ) : part.startsWith("`") ? (
      <kbd key={i} className="rounded border bg-muted/40 px-1 py-0.5 font-mono text-xs text-foreground">{part.slice(1, -1)}</kbd>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    )
  );
}
