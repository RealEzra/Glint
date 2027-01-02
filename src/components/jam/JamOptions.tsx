import { ShareServer } from "@/components/jam/JamServer";
import { SwitchRow } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { JamSettings } from "@/lib/jam/protocol";
import { isMainWindow } from "@/lib/runtime";
import { useAppStore } from "@/store/appStore";
import { isDj, isHost, useJamStore } from "@/store/jamStore";
import { canUseServer } from "@/store/serverStore";

/** Anyone in the Jam can put it on their own profile, since anyone can share the link too. */
function DiscordOption() {
  const discordOn = useAppStore((s) => s.discordStatus);
  const navigate = useAppStore((s) => s.navigate);
  const on = useJamStore((s) => s.onDiscord);
  const locked = useJamStore((s) => s.settings.locked);
  const setOn = useJamStore((s) => s.setOnDiscord);
  if (!discordOn) {
    return (
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium">Show a Join button on Discord</p>
          <p className="text-xs text-muted-foreground">First let Glint show what you play on Discord.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => navigate({ type: "settings", tab: "sharing" })}>Settings</Button>
      </div>
    );
  }
  return (
    <SwitchRow
      label="Show a Join button on Discord"
      desc={
        on && locked
          ? "Hidden while the Jam is locked."
          : "Anyone who can see your profile can then join this Jam. It shows while a song plays, but Discord doesn't show you your own button."
      }
      checked={on}
      onChange={setOn}
    />
  );
}

/** Only Jam servers that know a setting say what it is. */
const RULES: { key: keyof JamSettings; label: string; desc: string }[] = [
  { key: "turns", label: "Take turns as DJ", desc: "Each person's next song plays in turn, and its effects are up to them unless you chose a DJ." },
  { key: "aux", label: "Pass the aux", desc: "Everyone picks one song at a time, in turn, and the others score it." },
  { key: "everyoneControls", label: "Everyone controls the music", desc: "Anyone can pause, skip and jump around, not just you." },
  { key: "everyoneEffects", label: "Everyone changes the effects", desc: "Anyone can change them for everyone, not just the DJ." },
  { key: "hostAdds", label: "Only you add songs", desc: "The others can still vote to skip." },
  { key: "locked", label: "Lock the Jam", desc: "Nobody new can join, even with the link." },
];

export function JamOptions() {
  const host = useJamStore(isHost);
  const settings = useJamStore((s) => s.settings);
  const send = useJamStore((s) => s.send);
  const dj = useJamStore((s) => s.effects !== undefined && isDj(s));
  const discord = isMainWindow();
  if (!host && !dj && !discord) return null;
  // The DJ may share the effects, and the rest is up to the host
  const rules = host ? RULES : dj ? RULES.filter(({ key }) => key === "everyoneEffects") : [];
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <h2 className="font-semibold">Options</h2>
      {rules.filter(({ key }) => settings[key] !== undefined).map(({ key, label, desc }) => (
        <SwitchRow key={key} label={label} desc={desc} checked={settings[key]} onChange={(on) => send({ type: "settings", change: { [key]: on } })} />
      ))}
      {host && canUseServer() && <ShareServer />}
      {discord && <DiscordOption />}
    </Card>
  );
}
