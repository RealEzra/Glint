import { useEffect } from "react";
import { FolderOpen } from "lucide-react";
import { Segmented, SettingRow, SwitchRow } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useNowPlayingFiles } from "@/lib/stream/nowPlayingFiles";
import { songText } from "@/lib/stream/songText";
import { usePlayerStore } from "@/store/playerStore";

const QUIET = [
  { id: "empty", label: "Empty the files" },
  { id: "keep", label: "Keep the last song" },
] as const;

const SAMPLE = { title: "Midnight City", artist: "M83", album: "Hurry Up, We're Dreaming" };

/** Windows writes the full name of a folder with a prefix that nobody types. */
const shownFolder = (folder: string) => folder.replace(/^\\\\\?\\UNC\\/, "\\\\").replace(/^\\\\\?\\/, "");

/** The current song in two files, for programs that can't show a web page. */
export function SongFiles() {
  const { settings, problem, replaces, load, change, pickFolder, useFolder } = useNowPlayingFiles();
  const track = usePlayerStore((s) => s.track);
  useEffect(() => void load(), [load]);

  const folder = settings?.folder ?? "";
  const turn = (on: boolean) => {
    if (on && !folder) void pickFolder();
    else void change({ on });
  };
  const preview = settings ? songText(settings.template, track ?? SAMPLE) : "";

  return (
    <Card>
      <CardHeader>
        <CardTitle id="setting-song-files" className="text-base">Song and cover as files</CardTitle>
        <CardDescription>
          For programs that read files, such as a text or picture source in OBS. Glint keeps now-playing.txt and cover.png in a folder you choose, and
          updates them with every song from any app.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <SwitchRow
          label="Save the current song in a folder"
          desc={folder ? "Songs you skip right away are left out." : "You choose the folder first."}
          checked={Boolean(settings?.on)}
          disabled={!settings}
          onChange={turn}
        />
        {folder && settings && (
          <>
            <SettingRow label="Folder" desc={<span className="wrap-anywhere select-text">{shownFolder(folder)}</span>}>
              <Button variant="outline" size="sm" className="shrink-0" onClick={() => void pickFolder()}><FolderOpen /> Change</Button>
            </SettingRow>
            <div className="space-y-1.5">
              <label htmlFor="song-files-text" className="text-sm font-medium">Text</label>
              <textarea
                id="song-files-text"
                value={settings.template}
                onChange={(e) => void change({ template: e.target.value })}
                rows={2}
                maxLength={300}
                spellCheck={false}
                aria-describedby="song-files-help"
                className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <p id="song-files-help" className="text-xs text-muted-foreground">Glint fills in {"{title}"}, {"{artist}"} and {"{album}"}. The file says:</p>
              <p className="whitespace-pre-wrap rounded-xl border bg-muted/40 px-3 py-2 text-sm wrap-anywhere">{preview || "Nothing"}</p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="min-w-0">
                <p className="text-sm font-medium">When nothing plays</p>
                <p className="text-xs text-muted-foreground">Also while the music is paused, and after you close Glint.</p>
              </div>
              <Segmented label="When nothing plays" options={QUIET} value={settings.keepLast ? "keep" : "empty"} onChange={(id) => void change({ keepLast: id === "keep" })} />
            </div>
          </>
        )}
        <p role="status" className="text-xs text-destructive empty:hidden">{problem}</p>
      </CardContent>
      {replaces.length > 0 && (
        <ConfirmDialog
          title="Replace the files in this folder?"
          description={`It already has ${replaces.join(" and ")}. Glint would write the current song over ${replaces.length > 1 ? "them" : "it"}. If that's a picture or text of your own, choose another folder.`}
          action="Replace"
          permanent
          onConfirm={() => void useFolder(true)}
          onClose={() => void useFolder(false)}
        />
      )}
    </Card>
  );
}
