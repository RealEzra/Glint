import { Palette, Shapes, Wind } from "lucide-react";
import { ChoiceGrid, SettingRow, SwitchRow } from "@/components/settings/controls";
import { AccentOptions, AnimationFeelOption, CustomThemeOptions, ThemeOptions } from "@/components/settings/options";
import { SectionReset, SettingsCard } from "@/components/settings/SettingsCard";
import { GlintLogo } from "@/components/shared/GlintLogo";
import { useSystemReducedMotion } from "@/lib/motion";
import { APP_ICON_OPTIONS, useAppStore } from "@/store/appStore";

export function AppearanceTab() {
  const systemReducedMotion = useSystemReducedMotion();
  const followSystemMotion = useAppStore((s) => s.followSystemMotion);
  const setFollowSystemMotion = useAppStore((s) => s.setFollowSystemMotion);
  const ambientMotion = useAppStore((s) => s.ambientMotion);
  const setAmbientMotion = useAppStore((s) => s.setAmbientMotion);
  const appIcon = useAppStore((s) => s.appIcon);
  const setAppIcon = useAppStore((s) => s.setAppIcon);
  const matchTheme = useAppStore((s) => s.appIconUseThemeColor);
  const setMatchTheme = useAppStore((s) => s.setAppIconUseThemeColor);
  const appIconColor = useAppStore((s) => s.appIconColor);
  const setAppIconColor = useAppStore((s) => s.setAppIconColor);
  const activeAccentHex = useAppStore((s) => s.activeAccentHex);
  return (
    <>
      <SettingsCard icon={Palette} title="Theme and color">
        <ThemeOptions />
        <AccentOptions />
        <CustomThemeOptions />
      </SettingsCard>

      <SettingsCard icon={Wind} title="Motion">
        <AnimationFeelOption />
        <SwitchRow id="setting-ambient-background-motion" label="Moving backgrounds" desc="Drifting colors and visualizers behind the player." checked={ambientMotion} onChange={setAmbientMotion} />
        <SwitchRow
          id="setting-follow-the-systems-motion-setting"
          label="Follow the system's motion setting"
          desc={
            systemReducedMotion
              ? "Your system asks for less motion, so visualizers and animations are held back. Turn this off to keep them."
              : "If your system is set to reduce motion, Glint turns off visualizers and animations too."
          }
          checked={followSystemMotion}
          onChange={setFollowSystemMotion}
        />
      </SettingsCard>

      <SettingsCard icon={Shapes} title="App icon">
        <ChoiceGrid
          label="App icon"
          options={APP_ICON_OPTIONS}
          value={appIcon}
          onChange={setAppIcon}
          picture={(id) => <GlintLogo icon={id} color={matchTheme ? activeAccentHex : appIconColor} size={42} className="rounded-xl shadow-sm" />}
          className="grid-cols-3 sm:grid-cols-5"
        />
        <SwitchRow id="setting-app-icon" label="Match the accent color" checked={matchTheme} onChange={setMatchTheme} />
        {!matchTheme && (
          <SettingRow label="Icon color">
            <input type="color" aria-label="App icon color" value={appIconColor} onChange={(e) => setAppIconColor(e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent p-0.5" />
          </SettingRow>
        )}
      </SettingsCard>
      <SectionReset section="appearance" name="Appearance" />
    </>
  );
}
