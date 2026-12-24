import { invoke } from "@tauri-apps/api/core";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { isMainWindow } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

const STATUS = {
  shown: "Your current song is on your Discord profile.",
  missing: "Discord isn't open on this computer. Glint keeps looking for it.",
  idle: "Your status shows up when you play something.",
};

export function DiscordCard() {
  const on = useAppStore((s) => s.discordStatus);
  const setOn = useAppStore((s) => s.setDiscordStatus);
  const available = isMainWindow();
  const { data } = useQuery({
    queryKey: ["discord-state"],
    queryFn: () => invoke<keyof typeof STATUS>("get_discord_state"),
    enabled: available && on,
    refetchInterval: 2000,
    staleTime: 0,
  });

  return (
    <SettingsCard icon={MessageCircle} title="Discord">
      <SwitchRow
        id="setting-discord"
        label="Show what you play on Discord"
        desc={
          available
            ? "Anyone who can see your profile sees the title, artist, album and cover. This includes every app Glint follows, such as videos in your browser."
            : "Set this up in Glint's desktop app."
        }
        checked={available && on}
        disabled={!available}
        onChange={setOn}
      />
      {available && on && <p role="status" className="text-xs text-muted-foreground">{STATUS[data ?? "idle"]}</p>}
    </SettingsCard>
  );
}
