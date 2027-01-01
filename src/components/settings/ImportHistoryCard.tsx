import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, FileUp, History, Loader2, Trash2 } from "lucide-react";
import { SettingRow, SwitchRow } from "@/components/settings/controls";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { countsFrom } from "@/lib/history/countedApps";
import { type ImportPlan, type PastImport, pastImports, planImport, playsPerYear } from "@/lib/history/importPlays";
import type { SpotifyHistory, SpotifyPlay } from "@/lib/history/spotifyHistory";
import type { SpotifyAnswer } from "@/lib/history/spotifyHistory.worker";
import { everyTrack } from "@/lib/local/hiddenCopies";
import { isAndroidRuntime, isDemoMode, openExternalUrl } from "@/lib/runtime";
import { useExtrasStore } from "@/store/extrasStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/\.?$/, ".");
const plays = (n: number) => `${n.toLocaleString()} ${n === 1 ? "play" : "plays"}`;
const day = (time: number) => new Date(time).toLocaleDateString(undefined, { dateStyle: "long" });
const allPlays = () => {
  const { listeningHistory, leftOutPlays } = useExtrasStore.getState();
  return leftOutPlays.length > 0 ? [...listeningHistory, ...leftOutPlays] : listeningHistory;
};

/** Reads the files beside the app, which would stand still otherwise. */
function read(files: File[], progress: (done: number, total: number) => void, signal: AbortSignal): Promise<SpotifyHistory> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../../lib/history/spotifyHistory.worker.ts", import.meta.url), { type: "module" });
    const all: SpotifyPlay[] = [];
    signal.addEventListener("abort", () => worker.terminate());
    worker.onmessage = ({ data }: MessageEvent<SpotifyAnswer>) => {
      if ("done" in data) return progress(data.done, data.total);
      if ("part" in data) return void all.push(...data.part);
      worker.terminate();
      if ("history" in data) resolve({ ...data.history, plays: all });
      else reject(new Error(data.error));
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error("These files couldn't be read."));
    };
    worker.postMessage(files);
  });
}

/** Brings years of plays from Spotify, so Stats and For you don't begin empty. */
export function ImportHistoryCard() {
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<SpotifyHistory | null>(null);
  const reading = useRef<AbortController | null>(null);
  useEffect(() => () => reading.current?.abort(), []);

  const open = async (files: File[]) => {
    const stop = new AbortController();
    reading.current = stop;
    setBusy(true);
    setStatus("Reading the files...");
    try {
      setFound(await read(files, (done, total) => total > 1 && setStatus(`Reading file ${done + 1} of ${total}...`), stop.signal));
      setStatus(null);
    } catch (err) {
      setStatus(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsCard icon={History} title="Earlier plays">
      <SettingRow
        id="setting-import-history"
        label="Add your Spotify history"
        stacked
        desc={
          <span role="status">
            {status ?? "On Spotify's website you can ask for your “Extended streaming history”. It arrives by email after a few days or weeks. Choose the archive or the files in it here. Glint takes only the song, artist, album and time from them, and nothing leaves this device."}
          </span>
        }
      >
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className="animate-spin" /> : <FileUp />} Choose files
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void openExternalUrl("https://www.spotify.com/account/privacy/")}><ExternalLink /> Ask for it</Button>
        </div>
        <input
          ref={input}
          type="file"
          multiple
          // Android hides some files from some file apps when this is set
          accept={isAndroidRuntime() ? undefined : ".zip,.json,application/zip,application/json"}
          className="hidden"
          aria-label="Spotify history files"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = ""; // so the same files can be chosen again
            if (files.length > 0) void open(files);
          }}
        />
      </SettingRow>
      <PastImports />
      {found && <ImportDialog history={found} onClose={() => setFound(null)} />}
    </SettingsCard>
  );
}

function PastImports() {
  const counted = useExtrasStore((s) => s.listeningHistory);
  const leftOut = useExtrasStore((s) => s.leftOutPlays);
  const removeImport = useExtrasStore((s) => s.removeImport);
  const imports = useMemo(() => pastImports([...counted, ...leftOut]), [counted, leftOut]);
  const [asking, setAsking] = useState<PastImport | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  if (imports.length === 0) return null;
  const remove = async ({ id, plays: count }: PastImport) => {
    setRemoving(id);
    const { show, showError } = useMessageStore.getState();
    await removeImport(id).then(() => show(`Removed ${plays(count)} from Spotify`), () => showError("Not all of these plays could be removed. Try again."));
    setRemoving(null);
  };
  return (
    <ul className="space-y-1">
      {imports.map((past) => (
        <li key={past.id} className="flex items-center gap-3 rounded-xl bg-muted/50 py-1.5 pl-3 pr-1.5 text-sm">
          <p className="min-w-0 flex-1">
            {plays(past.plays)} from Spotify
            <span className="block text-xs text-muted-foreground">{day(past.first)} to {day(past.last)}. Added on {day(past.id)}.</span>
          </p>
          <Button variant="ghost" size="sm" className="shrink-0" disabled={removing !== null} aria-label={`Remove the ${plays(past.plays)} added on ${day(past.id)}`} onClick={() => setAsking(past)}>
            {removing === past.id ? <Loader2 className="animate-spin" /> : <Trash2 />} Remove
          </Button>
        </li>
      ))}
      {asking && (
        <ConfirmDialog
          title={`Remove ${plays(asking.plays)}?`}
          description="Only the plays from these files go. What Glint recorded itself stays, and you can add the files again."
          action="Remove"
          onConfirm={() => void remove(asking)}
          onClose={() => setAsking(null)}
        />
      )}
    </ul>
  );
}

function ImportDialog({ history, onClose }: { history: SpotifyHistory; onClose: () => void }) {
  const importPlays = useExtrasStore((s) => s.importPlays);
  const spotifyCounts = useExtrasStore((s) => countsFrom("Spotify", s.ignoredApps));
  const [withHidden, setWithHidden] = useState(false);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const anyHidden = useMemo(() => history.plays.some((p) => p.hidden), [history]);

  useEffect(() => {
    let current = true;
    setPlan(null);
    // Without them, plays that Glint already has would count twice
    if (!isDemoMode() && !useExtrasStore.getState().historyLoaded) {
      setError("Glint hasn't read your listening history yet. Try again in a moment.");
      return;
    }
    planImport(history, allPlays(), everyTrack(useLibraryStore.getState()), { withHidden, importId: Date.now() }).then(
      (next) => current && setPlan(next),
      (e) => current && setError(messageOf(e))
    );
    return () => {
      current = false;
    };
  }, [history, withHidden]);

  const add = async () => {
    if (!plan) return;
    const { plays: added } = plan;
    setError(null);
    setSaved(0);
    try {
      await importPlays(added, setSaved);
      const id = added[0].importId!;
      useMessageStore.getState().show(`Added ${plays(added.length)} from Spotify`, {
        undo: () => void useExtrasStore.getState().removeImport(id).catch(() => useMessageStore.getState().showError("Not all of these plays could be removed. Try again.")),
      });
      onClose();
    } catch (e) {
      console.warn("Import failed:", e);
      setError("There's no room left to save these plays, so none were added.");
      setSaved(null);
    }
  };

  const years = plan ? playsPerYear(plan.plays) : [];
  const most = Math.max(1, ...years.map((y) => y.plays));
  const leftOut = plan
    ? ([
        [plan.known, "that Glint already has"],
        [history.brief, "shorter than 20 seconds"],
        [history.spoken, "of podcasts, audiobooks and videos"],
        [plan.hidden, "from private sessions"],
      ] as const).filter(([n]) => n > 0)
    : [];
  const nothing = plan?.plays.length === 0;
  return (
    <Dialog open onOpenChange={(open) => !open && saved === null && onClose()}>
      <DialogContent className="flex max-h-[90vh] max-w-md flex-col">
        <DialogHeader>
          <DialogTitle>{!plan ? "Comparing with your plays..." : nothing ? "Nothing new to add" : `Add ${plays(plan.plays.length)} from Spotify?`}</DialogTitle>
          <DialogDescription>
            {!plan
              ? "Looking for plays that Glint already has."
              : nothing
                ? "Glint already has every play in these files that counts."
                : `From ${day(plan.plays[0].playedAt)} to ${day(plan.plays[plan.plays.length - 1].playedAt)}. They count in Stats, For you and smart playlists.`}
          </DialogDescription>
        </DialogHeader>
        {plan && (
          <div className="min-h-0 space-y-4 overflow-y-auto">
            {years.length > 0 && (
              <ul aria-label="Plays each year" className="space-y-1 text-xs tabular-nums">
                {years.map(({ year, plays: count }) => (
                  <li key={year} className="flex items-center gap-3">
                    <span className="w-9 shrink-0 text-muted-foreground">{year}</span>
                    <span aria-hidden className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(1, (count / most) * 100)}%` }} />
                    </span>
                    <span className="w-14 shrink-0 text-right">{count.toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            )}
            {leftOut.length > 0 && (
              <div className="text-sm">
                <p className="font-medium">Left out</p>
                <ul className="list-disc pl-5 text-muted-foreground">
                  {leftOut.map(([n, what]) => <li key={what}>{plays(n)} {what}</li>)}
                </ul>
              </div>
            )}
          </div>
        )}
        {anyHidden && (
          <SwitchRow label="Add private sessions too" desc="Plays you hid from your followers on Spotify." checked={withHidden} disabled={!plan || saved !== null} onChange={setWithHidden} />
        )}
        {!nothing && !spotifyCounts && <p className="text-sm text-muted-foreground">Spotify is off under “Apps that count”, so you'll only see these once you turn it on.</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex items-center justify-end gap-2">
          {saved !== null && plan && <p role="status" className="mr-auto text-xs tabular-nums text-muted-foreground">{Math.round((saved / plan.plays.length) * 100)}% saved</p>}
          <Button variant="ghost" size="sm" disabled={saved !== null} onClick={onClose}>{nothing ? "Close" : "Cancel"}</Button>
          {!nothing && (
            <Button size="sm" disabled={!plan || saved !== null} onClick={() => void add()}>
              {(!plan || saved !== null) && <Loader2 className="animate-spin" />} Add plays
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
