import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { RotateCcw, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { SettingsSection } from "@/lib/settingsSections";
import { useAppStore } from "@/store/appStore";

interface SettingsCardProps {
  icon: ComponentType<{ className?: string }>;
  title: string;
  desc?: ReactNode;
  /** Something for the card's top corner, like a status or a reset button. */
  aside?: ReactNode;
  children: ReactNode;
}

export function SettingsCard({ icon: Icon, title, desc, aside, children }: SettingsCardProps) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Icon className="h-4 w-4 text-primary" />
            {title}
          </CardTitle>
          {aside}
        </div>
        {desc && <CardDescription>{desc}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-5">{children}</CardContent>
    </Card>
  );
}

const UNDO_MS = 8000;

/** Resets one section right away, and offers to undo it for a few seconds. */
export function SectionReset({ section, name }: { section: SettingsSection; name: string }) {
  const resetSection = useAppStore((s) => s.resetSection);
  const [undo, setUndo] = useState<(() => void) | null>(null);

  useEffect(() => {
    if (!undo) return;
    const id = window.setTimeout(() => setUndo(null), UNDO_MS);
    return () => window.clearTimeout(id);
  }, [undo]);

  return (
    <div className="flex items-center justify-end gap-2">
      <span role="status" className="text-xs text-muted-foreground">{undo && `${name} settings were reset.`}</span>
      {undo ? (
        <Button variant="ghost" size="sm" onClick={() => { undo(); setUndo(null); }}><Undo2 /> Undo</Button>
      ) : (
        <Button variant="ghost" size="sm" onClick={() => { const revert = resetSection(section); setUndo(() => revert); }}><RotateCcw /> Reset {name === "Soloist" ? name : name.toLowerCase()} settings</Button>
      )}
    </div>
  );
}
