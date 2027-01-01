import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Keyboard, X } from "lucide-react";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { ShortcutsDialog } from "@/components/settings/ShortcutsDialog";
import { Button } from "@/components/ui/button";
import { isMac, isMainWindow } from "@/lib/runtime";
import { SHORTCUT_ACTIONS, shortcutFromEvent, shortcutLabel, type ShortcutAction, type Shortcuts } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";

/** Sends the shortcuts to the desktop app, and returns the ones it couldn't use. */
export async function applyShortcuts(on: boolean, shortcuts: Shortcuts): Promise<ShortcutAction[]> {
  if (!isMainWindow()) return [];
  return await invoke<ShortcutAction[]>("set_shortcuts", { shortcuts: on ? shortcuts : {} }).catch(() => []);
}

export function ShortcutsCard() {
  const on = useAppStore((s) => s.shortcutsOn);
  const shortcuts = useAppStore((s) => s.shortcuts);
  const setOn = useAppStore((s) => s.setShortcutsOn);
  const setShortcut = useAppStore((s) => s.setShortcut);
  const [recording, setRecording] = useState<ShortcutAction | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [failed, setFailed] = useState<ShortcutAction[]>([]);

  // Glint's own shortcuts are off while someone presses new keys, or the old ones would run instead
  useEffect(() => {
    let current = true;
    void applyShortcuts(on && !recording, shortcuts).then((bad) => {
      if (current && !recording) setFailed(bad);
    });
    return () => {
      current = false;
    };
  }, [on, shortcuts, recording]);
  useEffect(
    () => () => {
      const s = useAppStore.getState();
      void applyShortcuts(s.shortcutsOn, s.shortcuts);
    },
    []
  );

  useEffect(() => {
    if (!recording) return;
    const stop = () => setRecording(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) {
        stop();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        stop();
        return;
      }
      if (["Control", "Alt", "AltGraph", "Shift", "Meta"].includes(e.key)) return;
      const keys = shortcutFromEvent(e);
      if (!keys) {
        setMessage(isMac() ? "Hold ⌃, ⌥ or ⌘ with another key." : "Hold Ctrl or Alt with another key.");
        return;
      }
      const taken = SHORTCUT_ACTIONS.find((a) => a.id !== recording && shortcuts[a.id] === keys);
      if (taken) {
        setMessage(`${shortcutLabel(keys, isMac())} is already used for “${taken.name}”.`);
        return;
      }
      setMessage(null);
      setShortcut(recording, keys);
      stop();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", stop);
    };
  }, [recording, shortcuts, setShortcut]);

  return (
    <SettingsCard icon={Keyboard} title="Keyboard shortcuts">
      <SwitchRow
        id="setting-hotkeys"
        label="Use shortcuts in other apps"
        desc="They work wherever you are, so other apps can't use the same keys."
        checked={on}
        onChange={setOn}
      />
      {on && (
        <ul className="space-y-2 text-sm">
          {SHORTCUT_ACTIONS.map(({ id, name }) => (
            <li key={id} className="flex items-center justify-between gap-3">
              <span className="min-w-0">
                {name}
                {failed.includes(id) && <span className="block text-xs text-destructive">Another app is using these keys. Pick different ones.</span>}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  aria-label={`Change the shortcut for ${name}, now ${shortcuts[id] ? shortcutLabel(shortcuts[id], isMac()) : "none"}`}
                  onClick={() => {
                    setMessage(null);
                    setRecording(recording === id ? null : id);
                  }}
                  className={cn(
                    "min-h-8 min-w-28 cursor-pointer rounded-md border bg-muted/40 px-2.5 text-xs font-medium tabular-nums hover:border-primary/60",
                    recording === id && "border-primary text-primary"
                  )}
                >
                  {recording === id ? "Press keys..." : shortcuts[id] ? shortcutLabel(shortcuts[id], isMac()) : "None"}
                </button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove the shortcut for ${name}`}
                  className={cn(!shortcuts[id] && "invisible")}
                  onClick={() => {
                    setRecording(null);
                    setMessage(null);
                    setShortcut(id, "");
                  }}
                >
                  <X />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p role="status" className="text-xs text-muted-foreground empty:hidden">{message}</p>
      <SettingRow id="setting-all-shortcuts" label="All shortcuts" desc="Includes the keys for Glint's own window. You can also press ? to see them.">
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => setShowAll(true)}><Keyboard /> Show all</Button>
      </SettingRow>
      {showAll && <ShortcutsDialog onClose={() => setShowAll(false)} />}
    </SettingsCard>
  );
}
