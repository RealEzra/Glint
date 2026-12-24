import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useQuery } from "@tanstack/react-query";
import { Power } from "lucide-react";
import { SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { isMainWindow } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";

export function StartupCard() {
  const closeToTray = useAppStore((s) => s.closeToTray);
  const setCloseToTray = useAppStore((s) => s.setCloseToTray);
  const available = isMainWindow();
  const [failed, setFailed] = useState(false);
  // The system keeps this one, not Glint, so a backup can't turn it on for another computer
  const { data: autostart, refetch } = useQuery({
    queryKey: ["autostart"],
    queryFn: () => invoke<boolean>("get_autostart"),
    enabled: available,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

  const setAutostart = async (enabled: boolean) => {
    const worked = await invoke("set_autostart", { enabled }).then(() => true, () => false);
    setFailed(!worked);
    await refetch();
  };

  return (
    <SettingsCard icon={Power} title="Starting and closing">
      <SwitchRow
        id="setting-autostart"
        label="Start with the computer"
        desc={available ? "Opens Glint when you sign in." : "Set this up in Glint's desktop app."}
        checked={autostart ?? false}
        disabled={autostart === undefined}
        onChange={(on) => void setAutostart(on)}
      />
      {failed && <p role="alert" className="text-xs text-destructive">Your system didn't let Glint change this.</p>}
      <SwitchRow
        id="setting-close-to-tray"
        label="Close to the tray"
        desc="Closing the window keeps your music, the mini widget and other screens going. To quit, use the tray icon's menu."
        checked={available && closeToTray}
        disabled={!available}
        onChange={setCloseToTray}
      />
    </SettingsCard>
  );
}
