import { MessageCircle } from "lucide-react";
import { SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { type DiscordState, useDiscordState } from "@/hooks/useDiscordState";
import { isMainWindow } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

const SHOWN = "Discord has your current song. If you don't see it on your profile, turn on activity sharing in Discord's settings.";
const STATUS: Record<DiscordState, string> = {
  shown: SHOWN,
  "with-button": SHOWN,
  "without-button": SHOWN,
  missing: "Discord isn't open on this computer. Glint keeps looking for it.",
  refused: "Discord didn't accept this song. Glint tries again with the next one.",
  idle: "Nothing is playing. Paused songs don't show on Discord.",
};

export function DiscordCard() {
  const on = useAppStore((s) => s.discordStatus);
  const setOn = useAppStore((s) => s.setDiscordStatus);
  const available = isMainWindow();
  const state = useDiscordState(available && on);

  return (
    <SettingsCard icon={MessageCircle} title="Discord">
      <SwitchRow
        id="setting-discord"
        label="Show what you play on Discord"
        desc={
          available
            ? "Anyone who can see your profile sees the title, artist, album and cover. This includes every app that counts, such as videos in your browser. You can choose those apps below."
            : "Set this up in Glint's desktop app."
        }
        checked={available && on}
        disabled={!available}
        onChange={setOn}
      />
      {available && on && <p role="status" className="text-xs text-muted-foreground">{STATUS[state]}</p>}
    </SettingsCard>
  );
}
