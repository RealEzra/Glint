import { Palette, Shapes, Sparkles, Wind } from "lucide-react";
import { ChoiceGrid, SettingRow, SwitchRow } from "@/components/settings/controls";
import { LooksCard } from "@/components/settings/LooksCard";
import { AccentOptions, AnimationFeelOption, CustomThemeOptions, ThemeOptions } from "@/components/settings/options";
import { SectionReset, SettingsCard } from "@/components/settings/SettingsCard";
import { SurpriseShelf } from "@/components/settings/SurpriseShelf";
import { GlintLogo } from "@/components/shared/GlintLogo";
import { useSystemReducedMotion } from "@/lib/motion";
import { isAndroidRuntime } from "@/lib/runtime";
import { APP_ICON_OPTIONS, useAppStore } from "@/store/appStore";

export function AppearanceTab() {
  const systemReducedMotion = useSystemReducedMotion();
  const followSystemMotion = useAppStore((s) => s.followSystemMotion);
  const setFollowSystemMotion = useAppStore((s) => s.setFollowSystemMotion);
  const ambientMotion = useAppStore((s) => s.ambientMotion);
  const setAmbientMotion = useAppStore((s) => s.setAmbientMotion);
  const appBackdrop = useAppStore((s) => s.appBackdrop);
  const setAppBackdrop = useAppStore((s) => s.setAppBackdrop);
  const appIcon = useAppStore((s) => s.appIcon);
  const setAppIcon = useAppStore((s) => s.setAppIcon);
  const matchTheme = useAppStore((s) => s.appIconUseThemeColor);
  const setMatchTheme = useAppStore((s) => s.setAppIconUseThemeColor);
  const appIconColor = useAppStore((s) => s.appIconColor);
  const setAppIconColor = useAppStore((s) => s.setAppIconColor);
  const activeAccentHex = useAppStore((s) => s.activeAccentHex);
  const partyFound = useAppStore((s) => s.partyFound);
  const partyMode = useAppStore((s) => s.partyMode);
  const setPartyMode = useAppStore((s) => s.setPartyMode);
  const surprises = useAppStore((s) => s.surprises);
  const setSurprises = useAppStore((s) => s.setSurprises);
  return (
    <>
      <LooksCard />

      <SettingsCard icon={Palette} title="Theme and color">
        <ThemeOptions />
        <AccentOptions />
        <CustomThemeOptions />
      </SettingsCard>

      <SettingsCard icon={Wind} title="Motion">
        <AnimationFeelOption />
        <SwitchRow id="setting-app-backdrop" label="Album colors behind the app" desc="A soft glow from the playing song's cover, on every page. Flat themes, such as Swiss and Hi-Fi, keep their own background." checked={appBackdrop} onChange={setAppBackdrop} />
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
        <div id="setting-app-icon">
          <ChoiceGrid
            label="App icon"
            options={APP_ICON_OPTIONS}
            value={appIcon}
            onChange={setAppIcon}
            picture={(id) => <GlintLogo icon={id} color={matchTheme ? activeAccentHex : appIconColor} size={42} className="rounded-xl shadow-sm" />}
            className="grid-cols-3 sm:grid-cols-5"
          />
        </div>
        {/* Android only has the finished pictures */}
        {!isAndroidRuntime() && <SwitchRow label="Match the accent color" checked={matchTheme} onChange={setMatchTheme} />}
        {!isAndroidRuntime() && !matchTheme && (
          <SettingRow label="Icon color">
            <input type="color" aria-label="App icon color" value={appIconColor} onChange={(e) => setAppIconColor(e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent p-0.5" />
          </SettingRow>
        )}
      </SettingsCard>

      <SettingsCard icon={Sparkles} title="Surprises">
        {partyFound && (
          <SwitchRow id="setting-party-mode" label="Party mode" desc="A slow rainbow across all of Glint, instead of your own colors." checked={partyMode} onChange={setPartyMode} />
        )}
        <SwitchRow id="setting-surprises" label="Small surprises" desc="Little things that turn up now and then, such as snow in the Ambient player in December." checked={surprises} onChange={setSurprises} />
        {surprises && <SurpriseShelf />}
      </SettingsCard>
      <SectionReset section="appearance" name="Appearance" />
    </>
  );
}
