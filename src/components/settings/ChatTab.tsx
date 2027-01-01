import { DemoNote } from "@/components/demo/DemoNote";
import { ChatCommands } from "@/components/obs/ChatCommands";
import { SongFiles } from "@/components/obs/SongFiles";
import { SongRequests } from "@/components/obs/SongRequests";
import { StreamSongs } from "@/components/obs/StreamSongs";
import { ServerStatusRow, useServerInfo } from "@/components/settings/PairedDevices";
import { ResetButton } from "@/components/settings/SettingsCard";
import { lookLink } from "@/lib/obs";
import { hasDesktopPages, isTauriRuntime } from "@/lib/runtime";
import { DEFAULT_RULES } from "@/lib/stream/requests";
import { usePlayerStore } from "@/store/playerStore";
import { useStreamStore } from "@/store/streamStore";

/** Everything between a streamer and their chat. How the overlay looks has its own page. */
export function ChatTab() {
  const serverPort = usePlayerStore((s) => s.serverPort);
  const server = useServerInfo(isTauriRuntime());
  if (!hasDesktopPages()) return <p className="text-sm text-muted-foreground">Set this up in Glint's desktop app.</p>;
  const resetRules = () => {
    const { rules, setRules } = useStreamStore.getState();
    // The block list was typed in, so it stays
    setRules({ ...DEFAULT_RULES, blocked: rules.blocked });
    return () => setRules(rules);
  };
  return (
    <>
      <DemoNote>The links and requests here are made up. In the app, they work with your own chat.</DemoNote>
      <ServerStatusRow server={server} port={serverPort} onlyProblems />
      <ChatCommands serverPort={serverPort} />
      <SongRequests overlayUrl={`http://127.0.0.1:${serverPort}/obs?${lookLink(undefined, "requests")}`} />
      <StreamSongs />
      <SongFiles />
      <ResetButton name="Song request" reset={resetRules} />
    </>
  );
}
