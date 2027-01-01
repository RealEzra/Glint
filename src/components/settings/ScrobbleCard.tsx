import { useState } from "react";
import { AudioLines, ExternalLink, Loader2 } from "lucide-react";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { openExternalUrl } from "@/lib/runtime";
import { canScrobble, useScrobbleStore } from "@/store/scrobbleStore";

const count = (n: number) => `${n.toLocaleString()} ${n === 1 ? "play" : "plays"}`;

export function ScrobbleCard() {
  const account = useScrobbleStore((s) => s.account);
  return (
    <SettingsCard icon={AudioLines} title="ListenBrainz">
      {account ? <Connected name={account.name} on={account.on} /> : <Connect />}
    </SettingsCard>
  );
}

function Connect() {
  const connect = useScrobbleStore((s) => s.connect);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!token.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await connect(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <SettingRow
      stacked
      id="setting-listenbrainz"
      label="Send what you play to ListenBrainz"
      desc={
        canScrobble()
          ? "A free service that keeps your listening history and suggests music, also called scrobbling. Paste the user token from your ListenBrainz settings. It's saved on this device only."
          : "Set this up in Glint's desktop or Android app."
      }
    >
      {canScrobble() && (
        <>
          <div className="flex flex-wrap gap-2">
            <Input
              type="password"
              aria-label="ListenBrainz user token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void submit()}
              placeholder="User token"
              className="min-w-40 flex-1 font-mono text-xs"
            />
            <Button disabled={!token.trim() || busy} onClick={() => void submit()}>{busy && <Loader2 className="animate-spin" />} Connect</Button>
            <Button variant="outline" onClick={() => void openExternalUrl("https://listenbrainz.org/settings/")}><ExternalLink /> Get a token</Button>
          </div>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        </>
      )}
    </SettingRow>
  );
}

function Connected({ name, on }: { name: string; on: boolean }) {
  const { waiting, problem, disconnect, setOn } = useScrobbleStore();
  const [asking, setAsking] = useState(false);
  const status =
    problem === "denied"
      ? `ListenBrainz no longer accepts your token.${waiting > 0 ? ` ${count(waiting)} waiting to be sent.` : ""} Disconnect, then connect with a new one.`
      : waiting > 0
      ? `${count(waiting)} waiting to be sent. Glint tries again by itself.`
      : "All plays are sent.";

  return (
    <>
      <SettingRow id="setting-listenbrainz" label={`Connected as ${name}`} desc={<span role="status">{status}</span>}>
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => (waiting > 0 ? setAsking(true) : disconnect())}>Disconnect</Button>
      </SettingRow>
      <SwitchRow
        label="Send what I play"
        desc="Songs count after half their length or 4 minutes. Plays from every app that counts are sent, including videos. You can choose those apps below. If Spotify is already linked to ListenBrainz, its songs can count twice."
        checked={on}
        onChange={setOn}
      />
      {asking && (
        <ConfirmDialog
          title="Disconnect ListenBrainz?"
          description={`${count(waiting)} not sent yet will be lost there. Glint's own stats keep them.`}
          action="Disconnect"
          permanent
          onConfirm={disconnect}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}
