import { useState } from "react";
import { invoke } from "@/lib/ipc";
import { Ban, Check, ChevronDown, Copy, ExternalLink, Tv, X } from "lucide-react";
import { SettingRow, SliderRow, SwitchRow } from "@/components/settings/controls";
import { FitPreview } from "@/components/obs/FitPreview";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { getLanIp } from "@/lib/lanAddress";
import { lookLink, overlaySize, overlaySurface, overlayWidth, readableAccent, readObsConfig } from "@/lib/obs";
import { overlaySurfaceStyle } from "@/lib/obsSurface";
import { isTauriRuntime, openExternalUrl } from "@/lib/runtime";
import { RULE_RANGES, type SongRequest } from "@/lib/stream/requests";
import { cn } from "@/lib/utils";
import { type ObsFont, useAppStore } from "@/store/appStore";
import { isJamOn, useJamStore } from "@/store/jamStore";
import { useLibraryStore } from "@/store/libraryStore";
import { useMessageStore } from "@/store/messageStore";
import { usePlayerStore } from "@/store/playerStore";
import { useStreamStore } from "@/store/streamStore";

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

type PreviewBg = "checker" | "dark" | "light";

const FONT_STACKS: Record<ObsFont, string> = {
  system: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  serif: 'Georgia, "Times New Roman", Cambria, serif',
  display: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
};

const SAMPLE_REQUESTS: { title: string; artist: string; user: string; playing?: boolean }[] = [
  { title: "Midnight City", artist: "M83", user: "nova_streams", playing: true },
  { title: "Blinding Lights", artist: "The Weeknd", user: "alex_gg" },
  { title: "Instant Crush", artist: "Daft Punk", user: "kai_music" },
];

/** What viewers may request, and the requests themselves. */
export function SongRequests({ overlayUrl }: { overlayUrl: string }) {
  const { rules, requests, setRules, accept, remove } = useStreamStore();
  const localActive = usePlayerStore((s) => s.localActive);
  const serverPort = usePlayerStore((s) => s.serverPort);
  const hasSongs = useLibraryStore((s) => s.tracks.length > 0);
  const showToast = useMessageStore((s) => s.show);
  const activeAccentHex = useAppStore((s) => s.activeAccentHex);
  const obsConfig = readObsConfig(useAppStore());

  const [message, setMessage] = useState("");
  const [remoteLink, setRemoteLink] = useState<"" | "copied" | "failed" | "offline">("");
  const [previewBg, setPreviewBg] = useState<PreviewBg>("checker");

  const problem = !hasSongs
    ? "Requests need songs in Glint's library, and there are none yet."
    : !localActive
      ? "Requests don't work right now, because Glint isn't playing from its library. Viewers are told so. Play something from the library to start."
      : "";

  const slider = (key: keyof typeof RULE_RANGES, label: string, shown: string) => (
    <SliderRow label={label} value={rules[key]} shown={shown} min={RULE_RANGES[key][0]} max={RULE_RANGES[key][1]} step={1} onChange={(v) => setRules({ [key]: v })} />
  );
  const copyOverlay = async () => {
    try {
      await navigator.clipboard.writeText(overlayUrl);
      setMessage(`Copied the link. Add it to OBS as a Browser source, ${overlaySize("requests", obsConfig.obsScale)}.`);
    } catch {
      setMessage("Couldn't copy the link. Try again.");
    }
  };
  const copyRemoteOverlay = async () => {
    try {
      const lanIp = await getLanIp();
      if (!lanIp) return setRemoteLink("offline");
      const code = await invoke<string>("create_pairing_link");
      await navigator.clipboard.writeText(`http://${lanIp}:${serverPort}/obs?${lookLink(undefined, "requests")}#pair=${code}`);
      setRemoteLink("copied");
    } catch {
      setRemoteLink("failed");
    }
  };
  const acceptRequest = async (request: SongRequest) => {
    setMessage((await accept(request.id)) ? "" : isJamOn(useJamStore.getState()) ? "Requests have to wait until you leave the Jam." : "Play something from Glint's library first.");
  };
  const blockRequest = (request: SongRequest, kind: "song" | "artist") => {
    const hasArtist = Boolean(request.track.artist && request.track.artist !== "Unknown Artist");
    const entry =
      kind === "artist" && hasArtist
        ? request.track.artist.trim()
        : hasArtist
          ? `${request.track.title.trim()} - ${request.track.artist.trim()}`
          : request.track.title.trim();
    const lines = rules.blocked.split("\n").map((l) => l.trim()).filter(Boolean);
    const alreadyBlocked = lines.some((l) => l.toLowerCase() === entry.toLowerCase());
    const beforeBlocked = rules.blocked;
    if (!alreadyBlocked) {
      setRules({ blocked: [...lines, entry].join("\n") });
    }
    remove(request.id);
    showToast(`Blocked “${entry}”`, { undo: () => setRules({ blocked: beforeBlocked }) });
  };

  // Live items shown by obs.html (?view=requests): playing request first, then waiting (not unapproved asking)
  const livePlaying = requests.find((r) => r.state === "playing") ?? null;
  const liveWaiting = requests.filter((r) => r.state === "waiting");
  const liveRows = [
    ...(livePlaying ? [{ title: livePlaying.track.title, artist: livePlaying.track.artist, user: livePlaying.user, playing: true }] : []),
    ...liveWaiting.map((r) => ({ title: r.track.title, artist: r.track.artist, user: r.user, playing: false })),
  ];
  const isSample = liveRows.length === 0;
  const shownRows = (isSample ? SAMPLE_REQUESTS : liveRows).slice(0, 5);
  const moreCount = isSample ? 0 : Math.max(0, liveRows.length - shownRows.length);

  const accent =
    obsConfig.obsAccentOverride && /^#[0-9a-fA-F]{6}$/.test(obsConfig.obsAccentOverride)
      ? obsConfig.obsAccentOverride
      : readableAccent(activeAccentHex, overlaySurface(obsConfig.obsTheme, "requests"));
  const surfaceStyle = overlaySurfaceStyle({ layout: "requests", theme: obsConfig.obsTheme, opacity: obsConfig.obsOpacity, radius: obsConfig.obsRadius, accent, glow: obsConfig.obsGlow });
  const previewBgClass =
    previewBg === "light"
      ? "bg-gradient-to-br from-sky-100 via-zinc-100 to-indigo-100"
      : previewBg === "dark"
        ? "bg-gradient-to-br from-slate-950 via-zinc-900 to-neutral-950"
        : "obs-checkerboard bg-zinc-950/90";
  const alignClass =
    obsConfig.obsAlign === "center" ? "justify-center" : obsConfig.obsAlign === "right" ? "justify-end" : "justify-start";

  return (
    <Card>
      <CardHeader>
        <CardTitle id="setting-song-requests" className="text-base">Song requests</CardTitle>
        <CardDescription>
          Viewers pick songs from Glint's library with the chat command above. They play right after the current song, in the order they came in. Spotify and other
          apps can't take requests.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <SwitchRow label="Take song requests" desc="Chat commands need to be on too." checked={rules.on} onChange={(on) => setRules({ on })} />
        {rules.on && problem && <p role="status" className="rounded-xl border bg-muted/40 px-3 py-2 text-xs">{problem}</p>}

        {requests.length > 0 && (
          <ul aria-label="Requests" className="space-y-2">
            {requests.map((r) => {
              const hasArtist = Boolean(r.track.artist && r.track.artist !== "Unknown Artist");
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.track.title} <span className="font-normal text-muted-foreground">· {r.track.artist}</span></p>
                    <p className="truncate text-xs text-muted-foreground">
                      {r.state === "asking" ? "Waiting for you" : r.state === "playing" ? "Playing now" : "Up next"} · requested by {r.user}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {r.state === "asking" && (
                      <Button size="sm" aria-label={`Accept ${r.track.title}`} onClick={() => void acceptRequest(r)}><Check /> Accept</Button>
                    )}
                    {r.state !== "playing" && (
                      <>
                        <Button variant="ghost" size="sm" aria-label={`${r.state === "asking" ? "Reject" : "Remove"} ${r.track.title}`} onClick={() => remove(r.id)}>
                          <X /> {r.state === "asking" ? "Reject" : "Remove"}
                        </Button>
                        <div className="inline-flex items-center">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Block ${r.track.title}`}
                            onClick={() => blockRequest(r, "song")}
                            className={cn(hasArtist && "rounded-r-none pr-2")}
                          >
                            <Ban /> Block
                          </Button>
                          {hasArtist && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={`More block options for ${r.track.title}`}
                                  className="rounded-l-none px-1"
                                >
                                  <ChevronDown className="h-3.5 w-3.5" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={() => blockRequest(r, "song")}>
                                  <Ban /> Block song “{r.track.title}”
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => blockRequest(r, "artist")}>
                                  <Ban /> Block artist “{r.track.artist}”
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {rules.on && (
          <>
            <p className="text-xs text-muted-foreground">Requests are part of Up next. Playing another album or closing Glint drops the ones still waiting.</p>
            <SwitchRow label="Accept each request yourself" desc="Requests wait here until you accept or reject them. A paired phone can do that too, if you allow it in Settings > Phones and TVs." checked={rules.approve} onChange={(approve) => setRules({ approve })} />
            <div className="grid gap-4 sm:grid-cols-2">
              {slider("perViewer", "Waiting songs for each viewer", String(rules.perViewer))}
              {slider("most", "Waiting songs in total", String(rules.most))}
              {slider("maxMinutes", "Longest song", rules.maxMinutes === 0 ? "Any length" : count(rules.maxMinutes, "minute"))}
              {slider("noRepeat", "Don't repeat songs from the last", rules.noRepeat === 0 ? "Off" : count(rules.noRepeat, "song"))}
            </div>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Blocked songs and artists</span>
              <textarea
                value={rules.blocked}
                onChange={(e) => setRules({ blocked: e.target.value })}
                rows={3}
                placeholder="One on each line"
                className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
            <Separator />

            {/* Live Song Requests Overlay Preview */}
            <div className="overflow-hidden rounded-xl border">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-card px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <Tv className="h-4 w-4 text-primary" />
                  <span className="text-sm font-medium">Requests overlay preview</span>
                  <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {isSample ? "Sample" : "Live"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <div className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
                    {(
                      [
                        { id: "checker", label: "Transparent" },
                        { id: "dark", label: "Dark" },
                        { id: "light", label: "Light" },
                      ] as { id: PreviewBg; label: string }[]
                    ).map((bg) => (
                      <button
                        key={bg.id}
                        type="button"
                        aria-pressed={previewBg === bg.id}
                        onClick={() => setPreviewBg(bg.id)}
                        className={cn(
                          "cursor-pointer rounded-md px-2 py-0.5 font-medium transition-colors",
                          previewBg === bg.id
                            ? "bg-background text-foreground shadow-xs"
                            : "text-muted-foreground"
                        )}
                      >
                        {bg.label}
                      </button>
                    ))}
                  </div>
                  <span className="whitespace-nowrap text-xs text-muted-foreground">
                    Size: <strong>{overlaySize("requests", obsConfig.obsScale)}</strong>
                  </span>
                </div>
              </div>
              <div className={cn("flex min-h-[180px] w-full overflow-auto border-t p-4 transition-colors", previewBgClass, alignClass)}>
                <FitPreview width={overlayWidth("requests", obsConfig.obsScale)}>
                <div
                  className={cn("flex", alignClass)}
                  style={{
                    fontFamily: FONT_STACKS[obsConfig.obsFont],
                    zoom: obsConfig.obsScale,
                  }}
                >
                  <div
                    className={cn("flex w-[380px] max-w-full flex-col gap-1.5 px-[18px] py-[14px]", obsConfig.obsFlip && "text-right")}
                    style={surfaceStyle}
                  >
                    <div className="text-xs font-bold" style={{ color: accent }}>Song requests</div>
                    <div className="space-y-1.5">
                      {shownRows.map((row, idx) => (
                        <div key={`${row.title}-${row.user}-${idx}`} className="min-w-0">
                          <div className="truncate text-[15px] font-semibold leading-[22px]">
                            {row.title}{row.artist ? ` · ${row.artist}` : ""}
                          </div>
                          <div className="truncate text-xs font-medium leading-4 opacity-[0.68]">
                            {(row.playing ? "Playing now, requested by " : "Requested by ") + row.user}
                          </div>
                        </div>
                      ))}
                      {moreCount > 0 && (
                        <div className="text-xs opacity-[0.68]">and {moreCount} more</div>
                      )}
                    </div>
                  </div>
                </div>
                </FitPreview>
              </div>
              {isSample && (
                <p className="border-t bg-muted/30 px-3.5 py-2 text-xs text-muted-foreground">
                  Showing sample requests. The real overlay hides automatically when no requests are queued.
                </p>
              )}
            </div>

            <SettingRow label="Overlay with the requests" desc="Shows the next songs and who requested them, in the look you chose in Stream overlay. It hides while there are none.">
              <div className="flex shrink-0 items-center gap-1.5">
                <Button variant="outline" size="sm" onClick={() => void copyOverlay()}><Copy /> Copy link</Button>
                <Button variant="outline" size="icon-sm" onClick={() => openExternalUrl(overlayUrl)} title="Open in browser" aria-label="Open requests overlay in browser">
                  <ExternalLink className="h-3.5 w-3.5" />
                </Button>
              </div>
            </SettingRow>

            {isTauriRuntime() && (
              <>
                <SettingRow
                  id="setting-requests-other-computer"
                  label="For OBS on another computer"
                  desc="Copy this link and paste it into a Browser source there. It pairs that computer once, so use it within 10 minutes and don't share it."
                >
                  <Button variant="outline" size="sm" className="shrink-0" onClick={() => void copyRemoteOverlay()}><Copy /> Copy link</Button>
                </SettingRow>
                <p role="status" className="text-xs text-muted-foreground empty:hidden">
                  {remoteLink === "copied" && "Link copied. Copy a new one if you need to pair again."}
                  {remoteLink === "failed" && "Couldn't copy the link. Try again."}
                  {remoteLink === "offline" && "Connect this computer to your network first."}
                </p>
              </>
            )}
          </>
        )}
        <p role="status" className="text-xs text-muted-foreground empty:hidden">{message}</p>
      </CardContent>
    </Card>
  );
}
