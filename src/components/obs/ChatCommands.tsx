import { useEffect, useState } from "react";
import { invoke } from "@/lib/native";
import { Copy, Eye, EyeOff, KeyRound } from "lucide-react";
import { Segmented, SettingRow, SwitchRow } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Separator } from "@/components/ui/separator";
import { useLanAddress } from "@/lib/lanAddress";
import { CHAT_COMMANDS, type ChatCommand, chatLink, type ChatTool } from "@/lib/stream/links";

interface StreamTools {
  on: boolean;
  skip: boolean;
  network: boolean;
  key: string;
}

const TOOLS = [
  { id: "streamerbot", label: "Streamer.bot" },
  { id: "other", label: "Other tools" },
] as const;

/** Links that let a chat tool ask Glint for the song and send it requests. */
export function ChatCommands({ serverPort }: { serverPort: number }) {
  const [tools, setTools] = useState<StreamTools | null>(null);
  const { lanIp } = useLanAddress();
  const [tool, setTool] = useState<ChatTool>("streamerbot");
  // Streamers share their screen, and anyone with the key could send commands
  const [revealed, setRevealed] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    invoke<StreamTools>("get_stream_tools").then(setTools, () => setMessage("Couldn't load the chat commands."));
  }, []);

  const change = async (patch: Partial<StreamTools>) => {
    if (!tools) return;
    const { on, skip, network } = { ...tools, ...patch };
    try {
      setTools(await invoke<StreamTools>("set_stream_tools", { on, skip, network }));
      setMessage("");
    } catch (e) {
      setMessage(String(e));
    }
  };
  const resetKey = async () => {
    try {
      setTools(await invoke<StreamTools>("reset_stream_key"));
      setMessage("The old links stopped working. Copy the new ones into your chat tool.");
    } catch (e) {
      setMessage(String(e));
    }
  };

  const origin = `http://${tools?.network && lanIp ? lanIp : "127.0.0.1"}:${serverPort}`;
  const copy = async (command: ChatCommand) => {
    if (!tools) return;
    try {
      await navigator.clipboard.writeText(chatLink(origin, tools.key, command, tool));
      setMessage(`Copied the link for “${command.label}”.`);
    } catch {
      setMessage("Couldn't copy the link. Try again.");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle id="setting-chat-commands" className="text-base">Chat commands</CardTitle>
        <CardDescription>
          Let your chat ask for the song or request one. Glint doesn't sign in to Twitch, YouTube or Kick. A chat tool you already use, like
          Streamer.bot, opens a link from Glint and posts the answer.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <SwitchRow label="Allow chat commands" desc="The links below only work while this is on." checked={tools?.on ?? false} disabled={!tools} onChange={(on) => void change({ on })} />
        {tools?.on && (
          <>
            <SwitchRow label="Let chat skip songs" desc="Limit who can use this command in your chat tool, for example to moderators." checked={tools.skip} onChange={(skip) => void change({ skip })} />
            <SwitchRow
              label="Chat tool on another computer"
              desc="Other computers on your network can use the links too. They then contain this computer's network address, so copy them again if you change this."
              checked={tools.network}
              onChange={(network) => void change({ network })}
            />
            <Separator />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Segmented label="Chat tool" options={TOOLS} value={tool} onChange={setTool} />
              <Button variant="ghost" size="sm" onClick={() => setRevealed(!revealed)}>{revealed ? <EyeOff /> : <Eye />} {revealed ? "Hide the key" : "Show the key"}</Button>
            </div>
            <ul className="space-y-2">
              {CHAT_COMMANDS.filter((c) => c.id !== "skip" || tools.skip).map((command) => (
                <li key={command.id} className="flex items-center gap-3 rounded-xl border bg-muted/40 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{command.label} <span className="font-normal text-muted-foreground">such as {command.example}</span></p>
                    <code className="block truncate text-xs text-muted-foreground">{chatLink(origin, revealed ? tools.key : "••••••••", command, tool)}</code>
                  </div>
                  <Button variant="outline" size="sm" className="shrink-0" aria-label={`Copy the link for ${command.label}`} onClick={() => void copy(command)}><Copy /> Copy link</Button>
                </li>
              ))}
            </ul>
            {tool === "streamerbot" ? (
              <ol className="list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
                <li>In <strong>Commands</strong>, add a command such as <strong>!song</strong>. For requests, set its location to <strong>Start</strong>, so the song's name can follow it.</li>
                <li>In <strong>Actions</strong>, add an action, and give it the trigger <strong>Core &gt; Commands &gt; Command Triggered</strong> with that command.</li>
                <li>Add the sub-action <strong>Core &gt; Network &gt; Fetch URL</strong>. Paste the link and enter <strong>glint</strong> as the variable name.</li>
                <li>Add a sub-action that sends a chat message on Twitch, YouTube or Kick, with <strong>%glint%</strong> as the message.</li>
              </ol>
            ) : (
              <p className="text-xs text-muted-foreground">
                This works with any tool that can open a web address and post what it says. In the link, replace <strong>VIEWER</strong> with your tool's variable for
                the viewer's name, and <strong>MESSAGE</strong> with the one for the text after the command. If there's a URL-encoded version of it, use that one.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Anyone who has a link can send these commands{tools.network ? " from your network" : " from this computer"}, so don't show the links on stream.
            </p>
            <Separator />
            <SettingRow label="New key" desc="If someone saw your links, make new ones. The old ones stop working.">
              <Button variant="outline" size="sm" className="shrink-0" onClick={() => setResetting(true)}><KeyRound /> Make a new key</Button>
            </SettingRow>
          </>
        )}
        <p role="status" className="text-xs text-muted-foreground empty:hidden">{message}</p>
      </CardContent>
      {resetting && (
        <ConfirmDialog
          title="Make a new key?"
          description="All links you copied before stop working. You'll need to copy them into your chat tool again."
          action="Make a new key"
          permanent
          onConfirm={() => void resetKey()}
          onClose={() => setResetting(false)}
        />
      )}
    </Card>
  );
}
