import { createContext, useContext, type ComponentType, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { SettingsSection } from "@/lib/settingsSections";
import { useAppStore } from "@/store/appStore";
import { useMessageStore } from "@/store/messageStore";

/** The page of Settings around a card: its name, and the place beside it for buttons. */
export const SettingsPageContext = createContext<{ name: string; actions: HTMLElement | null }>({ name: "", actions: null });

interface SettingsCardProps {
  icon: ComponentType<{ className?: string }>;
  title: string;
  desc?: ReactNode;
  /** Something for the card's top corner, like a status or a button. */
  aside?: ReactNode;
  children: ReactNode;
}

export function SettingsCard({ icon: Icon, title, desc, aside, children }: SettingsCardProps) {
  const { name } = useContext(SettingsPageContext);
  // The page's heading already says it
  const titled = title !== name;
  const headed = titled || Boolean(desc) || Boolean(aside);
  return (
    <Card>
      {headed && (
        <CardHeader>
          {(titled || aside) && (
            <div className="flex items-center justify-between gap-3">
              {titled && (
                <CardTitle className="flex items-center gap-2 text-base">
                  <Icon className="h-4 w-4 text-primary" />
                  {title}
                </CardTitle>
              )}
              {aside}
            </div>
          )}
          {desc && <CardDescription>{desc}</CardDescription>}
        </CardHeader>
      )}
      <CardContent className={headed ? "space-y-5" : "space-y-5 pt-6"}>{children}</CardContent>
    </Card>
  );
}

/** Resets right away and offers to undo it. It's in the same place on every page: beside the page's name. */
export function ResetButton({ name, reset }: { name: string; reset: () => () => void }) {
  const { actions } = useContext(SettingsPageContext);
  if (!actions) return null;
  return createPortal(
    <Button
      variant="ghost"
      size="sm"
      aria-label={`Reset ${name} settings`}
      title={`Reset ${name} settings`}
      onClick={() => useMessageStore.getState().show(`${name} settings were reset`, { undo: reset() })}
    >
      <RotateCcw /> Reset
    </Button>,
    actions
  );
}

export function SectionReset({ section, name }: { section: SettingsSection; name: string }) {
  const resetSection = useAppStore((s) => s.resetSection);
  return <ResetButton name={name} reset={() => resetSection(section)} />;
}
