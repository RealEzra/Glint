import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CUTS, HOLD_EFFECTS } from "@/lib/local/effects";
import { keyLabel, playerKeys, WIDGET_KEYS } from "@/lib/playerKeys";
import { isDemoMode, isMac, isMainWindow } from "@/lib/runtime";
import { SHORTCUT_ACTIONS, shortcutLabel } from "@/lib/shortcuts";
import { useAppStore } from "@/store/appStore";
import { usePlayerStore } from "@/store/playerStore";

/** Every shortcut that works here, with the person's own keys. Mount it only while it's open. */
export function ShortcutsDialog({ webPlayer = false, onClose }: { webPlayer?: boolean; onClose: () => void }) {
  const on = useAppStore((s) => s.shortcutsOn);
  const shortcuts = useAppStore((s) => s.shortcuts);
  const desktop = isMainWindow() || isDemoMode();
  const hasEffects = usePlayerStore((s) => s.localActive) && desktop;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] w-[calc(100%-2rem)] max-w-md grid-rows-[auto_minmax(0,1fr)_auto] rounded-xl">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription className="sr-only">Every key you can use with Glint</DialogDescription>
        </DialogHeader>
        <div tabIndex={0} role="region" aria-label="Shortcuts" className="-mx-2 space-y-6 overflow-y-auto px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Keys title="In Glint" keys={playerKeys(webPlayer).map((k) => [k.name, keyLabel(k, isMac())])} />
          {hasEffects && <Keys title="Effects" note="Hold the key while your own music plays." keys={HOLD_EFFECTS.map(({ label }, i) => [label, String(i + 1)])} />}
          {hasEffects && <Keys title="Take out" note="Tap to keep it out, or hold." keys={CUTS.map(({ label, key }) => [label, key])} />}
          {desktop && (
            <Keys
              title="In any app"
              note={on ? "Change these in Settings > Keyboard shortcuts." : "These are off. Turn them on in Settings > Keyboard shortcuts."}
              keys={on ? SHORTCUT_ACTIONS.map(({ id, name }) => [name, shortcuts[id] && shortcutLabel(shortcuts[id], isMac())]) : []}
            />
          )}
          {desktop && <Keys title="In the mini widget" note="Click the widget first." keys={WIDGET_KEYS.map((k) => [k.name, k.label])} />}
        </div>
        <div className="flex justify-end">
          <Button autoFocus size="sm" onClick={onClose}>Done</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Pairs of what a key does and the key. An action without a key shows "None". */
function Keys({ title, note, keys }: { title: string; note?: string; keys: [name: string, key: string][] }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-primary">{title}</h3>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      {keys.length > 0 && (
        <dl className="space-y-1.5 text-sm">
          {keys.map(([name, key]) => (
            <div key={name} className="flex items-center justify-between gap-3">
              <dt>{name}</dt>
              <dd>
                {key ? (
                  <kbd className="inline-block min-w-7 rounded border bg-muted/40 px-1.5 py-0.5 text-center font-sans text-xs font-medium">{key}</kbd>
                ) : (
                  <span className="text-xs text-muted-foreground">None</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
