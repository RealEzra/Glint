import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Library, Loader2, Server } from "lucide-react";
import { DemoNote } from "@/components/demo/DemoNote";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { toServerError } from "@/lib/server/request";
import { useAppStore } from "@/store/appStore";
import { type ServerInfo, useServerStore } from "@/store/serverStore";

type Result = { text: string; failed: boolean } | null;
type Task = "test" | "connect" | null;

/** Desktop only: Android's player reads files itself, and has no way to sign in to a server. */
export function MusicServerCard() {
  const server = useServerStore((s) => s.server);
  const [editing, setEditing] = useState(false);
  return (
    <SettingsCard icon={Server} title="Music server">
      <DemoNote>This server is made up. The demo ignores what you type here and always connects to it.</DemoNote>
      {server && !editing ? <Connected server={server} onEdit={() => setEditing(true)} /> : <SignIn server={server} onDone={() => setEditing(false)} />}
    </SettingsCard>
  );
}

function SignIn({ server, onDone }: { server: ServerInfo | null; onDone: () => void }) {
  const queryClient = useQueryClient();
  const { test, connect } = useServerStore.getState();
  const [address, setAddress] = useState(server?.address ?? "");
  const [username, setUsername] = useState(server?.username ?? "");
  const [secret, setSecret] = useState("");
  const [apiKey, setApiKey] = useState(false);
  const [task, setTask] = useState<Task>(null);
  const [result, setResult] = useState<Result>(null);
  const complete = Boolean(address.trim() && secret && (apiKey || username.trim()));

  const run = async (next: Task) => {
    if (!complete || task) return;
    setTask(next);
    setResult(null);
    const typed = { address, username, secret, apiKey };
    try {
      if (next === "test") {
        const { name } = await test(typed);
        setResult({ text: `It works. This is ${name}.`, failed: false });
      } else {
        await connect(typed);
        queryClient.removeQueries({ queryKey: ["music-server"] });
        onDone();
      }
    } catch (err) {
      setResult({ text: toServerError(err).message, failed: true });
    }
    setTask(null);
  };

  return (
    <SettingRow
      stacked
      id="setting-music-server"
      label={server ? "Change the sign-in" : "Play music from your own server"}
      desc="Works with Downtify, Navidrome and other servers with the Subsonic API. For Downtify, make an app password in its Settings > Apps > Subsonic apps and use that. Glint keeps the sign-in on this computer only, and it isn't in backups."
    >
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run("connect");
        }}
      >
        <Input aria-label="Server address" inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="http://192.168.1.10:4533" value={address} onChange={(e) => setAddress(e.target.value)} className="font-mono text-xs" />
        <div className="flex flex-wrap gap-2">
          {!apiKey && <Input aria-label="Username" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="Username" value={username} onChange={(e) => setUsername(e.target.value)} className="min-w-40 flex-1 text-xs" />}
          <Input type="password" autoComplete="off" aria-label={apiKey ? "API key" : "Password"} placeholder={apiKey ? "API key" : "Password"} value={secret} onChange={(e) => setSecret(e.target.value)} className="min-w-40 flex-1 text-xs" />
        </div>
        <SwitchRow
          label="Use an API key"
          desc="Instead of a username and password, if your server has them."
          checked={apiKey}
          onChange={(on) => {
            setApiKey(on);
            setSecret("");
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!complete || task !== null}>{task === "connect" && <Loader2 className="animate-spin" />} Connect</Button>
          <Button type="button" variant="outline" disabled={!complete || task !== null} onClick={() => void run("test")}>{task === "test" && <Loader2 className="animate-spin" />} Test connection</Button>
          {server && <Button type="button" variant="ghost" disabled={task !== null} onClick={onDone}>Cancel</Button>}
        </div>
      </form>
      <p role="status" className={result?.failed ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{result?.text}</p>
    </SettingRow>
  );
}

function Connected({ server, onEdit }: { server: ServerInfo; onEdit: () => void }) {
  const queryClient = useQueryClient();
  const reportPlays = useServerStore((s) => s.reportPlays);
  const { check, disconnect, setReportPlays } = useServerStore.getState();
  const navigate = useAppStore((s) => s.navigate);
  const [checking, setChecking] = useState(false);
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<Result>(null);

  const test = async () => {
    setChecking(true);
    setResult(null);
    try {
      await check();
      setResult({ text: "The connection works.", failed: false });
    } catch (err) {
      setResult({ text: toServerError(err).message, failed: true });
    }
    setChecking(false);
  };
  const leave = async () => {
    try {
      await disconnect();
      queryClient.removeQueries({ queryKey: ["music-server"] });
    } catch (err) {
      setResult({ text: toServerError(err).message, failed: true });
    }
  };

  return (
    <>
      <SettingRow
        stacked
        id="setting-music-server"
        label={`Connected to ${server.name}`}
        desc={<span className="break-all">{server.address}{server.username && ` as ${server.username}`}</span>}
      >
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => navigate({ type: "library", page: { kind: "server", page: { kind: "albums" } } })}><Library /> Browse music</Button>
          <Button size="sm" variant="outline" disabled={checking} onClick={() => void test()}>{checking && <Loader2 className="animate-spin" />} Test connection</Button>
          <Button size="sm" variant="outline" onClick={onEdit}>Change sign-in</Button>
          <Button size="sm" variant="outline" onClick={() => setAsking(true)}>Disconnect</Button>
        </div>
        <p role="status" className={result?.failed ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{result?.text}</p>
      </SettingRow>
      <SwitchRow
        id="setting-music-server-plays"
        label="Tell the server what I play"
        desc="Its own play counts and stats then include songs you play from it in Glint. If the server also sends plays to ListenBrainz and you connected that in Glint, they count twice there."
        checked={reportPlays}
        onChange={setReportPlays}
      />
      {asking && (
        <ConfirmDialog
          title={`Disconnect ${server.name}?`}
          description="Glint forgets the sign-in. Its songs stay in your playlists and favorites, and play again when you connect the same server."
          action="Disconnect"
          onConfirm={() => void leave()}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}
