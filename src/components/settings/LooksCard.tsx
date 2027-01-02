import { useRef, useState } from "react";
import { Check, ExternalLink, FileUp, Images, Link, MoreHorizontal, Pencil, Plus, Save, Trash2, Wand2 } from "lucide-react";
import { NameDialog } from "@/components/library/NameDialog";
import { LayoutPreview, ThemePreview } from "@/components/settings/previews";
import { SaveLookDialog } from "@/components/settings/SaveLookDialog";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { sceneNow } from "@/lib/applyScene";
import { lookFile, lookFrom, lookLink, MAX_LOOKS, MAX_NAME, parseLook, sameLook, type SavedLook } from "@/lib/looks";
import { isAndroidRuntime, openExternalUrl } from "@/lib/runtime";
import { saveFile } from "@/lib/saveFile";
import { sceneParts } from "@/lib/scene";
import { STARTER_LOOKS } from "@/lib/starterLooks";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { useLookStore } from "@/store/lookStore";
import { useMessageStore } from "@/store/messageStore";

type Asking = { kind: "new" | "add" } | { kind: "rename"; look: SavedLook };

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Takes a link, a code or a file someone shared. */
function AddLookDialog({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const tryLook = useLookStore((s) => s.tryLook);

  const open = (shared: string) => {
    try {
      const look = parseLook(shared);
      onClose();
      tryLook(look, true);
    } catch (err) {
      setError(messageOf(err));
    }
  };

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Add a look</DialogTitle>
          <DialogDescription>Paste a link or code, or choose a file. You see the look before anything changes.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) open(text); }}>
          <Input autoFocus value={text} aria-label="Link or code" placeholder="Link or code" onChange={(e) => { setText(e.target.value); setError(""); }} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-between gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}><FileUp /> Choose file</Button>
            <Button type="submit" size="sm" disabled={!text.trim()}>Preview</Button>
          </div>
        </form>
        <input
          ref={input}
          type="file"
          accept={isAndroidRuntime() ? undefined : ".json,application/json"}
          className="hidden"
          aria-label="Look file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // so the same file can be chosen again
            // Far larger than any look, so there's no need to read it all
            if (file) void file.slice(0, 100_000).text().then(open, () => setError("This file can't be read."));
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Saved looks: theme, layout, colors, lyrics style and visualizer together. */
export function LooksCard() {
  const looks = useAppStore((s) => s.looks);
  const setLooks = useAppStore((s) => s.setLooks);
  // The whole store, so that "in use" follows every setting in a look
  const current = lookFrom(useAppStore(), "Now");
  const { trying, tryLook, use } = useLookStore();
  const { show, showError } = useMessageStore.getState();
  const [asking, setAsking] = useState<Asking | null>(null);
  const close = () => setAsking(null);

  const change = (id: string, patch: Partial<SavedLook>) => setLooks(looks.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const remove = (look: SavedLook) => {
    const before = looks;
    setLooks(looks.filter((l) => l.id !== look.id));
    show(`Deleted “${look.name}”.`, { undo: () => setLooks(before) });
  };
  const replace = async (look: SavedLook) => {
    const scene = look.scene && (await sceneNow(look.scene));
    const before = useAppStore.getState().looks;
    const { settings, visualizer } = lookFrom(useAppStore.getState(), look.name);
    setLooks(before.map((l) => (l.id === look.id ? { ...l, settings, visualizer, ...(scene && { scene }) } : l)));
    show(`“${look.name}” is now the look you have`, { undo: () => setLooks(before) });
  };
  const copyLink = async (look: SavedLook) => {
    try {
      await navigator.clipboard.writeText(lookLink(look));
      show(`Copied the link for “${look.name}”.${look.scene ? ` It doesn't have your ${sceneParts(look.scene)}.` : ""}`);
    } catch {
      showError("Couldn't copy the link. Try again.");
    }
  };
  const saveLook = async (look: SavedLook) => {
    const name = look.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "look";
    try {
      if (await saveFile(`${name}.glint-look.json`, lookFile(look))) show(`Look saved to a file.${look.scene ? ` It doesn't have your ${sceneParts(look.scene)}.` : ""}`);
    } catch (err) {
      showError(`The file wasn't saved. ${messageOf(err)}`);
    }
  };

  return (
    <SettingsCard
      icon={Images}
      title="Looks"
      desc="A look is your theme, layout, colors, lyrics style and visualizer in one. Save the ones you like, with your lights and equalizer if you want, or share them with a link. Nothing about you or your music is in them."
      aside={<Button variant="outline" size="sm" className="shrink-0" disabled={looks.length >= MAX_LOOKS} onClick={() => setAsking({ kind: "new" })}><Plus /> Save this look</Button>}
    >
      {looks.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">Saved looks</p>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {looks.map((look) => {
              const inUse = !trying && sameLook(look, current);
              return (
                <li key={look.id} className={cn("flex items-center gap-1 rounded-xl border pr-1", inUse ? "border-primary bg-primary/15" : "border-border/70")}>
                  <button
                    type="button"
                    aria-label={inUse ? `${look.name}, in use` : `Preview ${look.name}`}
                    onClick={() => tryLook(look)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl p-2 text-left"
                  >
                    <span className="grid w-28 shrink-0 grid-cols-2 gap-1"><ThemePreview style={look.settings.uiStyle} /><LayoutPreview layout={look.settings.widgetLayout} /></span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-sm font-medium"><span className="line-clamp-2">{look.name}</span>{inUse && <Check aria-hidden className="h-3.5 w-3.5 shrink-0 text-primary" />}</span>
                      {look.author && <span className="block truncate text-xs text-muted-foreground">by {look.author}</span>}
                      {look.scene && <span className="line-clamp-2 text-xs text-muted-foreground">With {sceneParts(look.scene)}</span>}
                    </span>
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`More for ${look.name}`}><MoreHorizontal /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {/* The lights and the equalizer can be different now */}
                      <DropdownMenuItem disabled={inUse && !look.scene} onSelect={() => use(look)}><Wand2 /> Use now</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void copyLink(look)}><Link /> Copy link</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void saveLook(look)}><Save /> Save to a file</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => setAsking({ kind: "rename", look })}><Pencil /> Rename</DropdownMenuItem>
                      <DropdownMenuItem disabled={inUse && !look.scene} onSelect={() => void replace(look)}><Save /> Replace with current look</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => remove(look)}><Trash2 /> Delete</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div id="setting-looks" className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">Starter looks</p>
          <p className="text-xs text-muted-foreground">Click any look to preview, or apply directly</p>
        </div>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {STARTER_LOOKS.map((look) => {
            const inUse = !trying && sameLook(look, current);
            const previewing = Boolean(trying && sameLook(look, trying.look));
            return (
              <li
                key={look.id}
                className={cn(
                  "flex items-center gap-1 rounded-xl border pr-1.5 transition-colors",
                  inUse
                    ? "border-primary bg-primary/15"
                    : previewing
                      ? "border-primary/60 bg-primary/10"
                      : "border-border/70 hover:border-border"
                )}
              >
                <button
                  type="button"
                  aria-label={inUse ? `${look.name}, in use` : `Preview ${look.name}`}
                  onClick={() => tryLook(look)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl p-2 text-left"
                >
                  <span className="grid w-28 shrink-0 grid-cols-2 gap-1 max-[479px]:w-14 max-[479px]:grid-cols-1"><ThemePreview style={look.settings.uiStyle} /><span className="contents max-[479px]:hidden"><LayoutPreview layout={look.settings.widgetLayout} /></span></span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-sm font-medium"><span className="line-clamp-2">{look.name}</span>{inUse && <Check aria-hidden className="h-3.5 w-3.5 shrink-0 text-primary" />}</span>
                    <span className="line-clamp-2 text-xs text-muted-foreground">{look.tagline}</span>
                  </span>
                </button>
                <Button
                  type="button"
                  variant={inUse ? "ghost" : "outline"}
                  size="sm"
                  className="h-7 shrink-0 px-2.5 text-xs"
                  disabled={inUse}
                  aria-label={`Apply ${look.name}`}
                  onClick={() => use(look)}
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  {inUse ? "Active" : "Apply"}
                </Button>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setAsking({ kind: "add" })}><Link /> Add a shared look</Button>
        <Button variant="ghost" size="sm" onClick={() => void openExternalUrl("https://glintmedia.app/looks")}><ExternalLink /> Find looks</Button>
      </div>

      {asking?.kind === "add" && <AddLookDialog onClose={close} />}
      {asking?.kind === "new" && <SaveLookDialog onClose={close} />}
      {asking?.kind === "rename" && (
        <NameDialog title="Rename look" field="Look name" initial={asking.look.name} action="Rename" onSubmit={(name) => change(asking.look.id, { name: [...name].slice(0, MAX_NAME).join("") })} onClose={close} />
      )}
    </SettingsCard>
  );
}
